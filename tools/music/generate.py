"""Samarkand's music, generated on this PC with ACE-Step 1.5 (MIT licence). See README.md beside this file.

  $env:PYTHONUTF8=1; D:/VoiceGen/ace/env/Scripts/python.exe tools/music/generate.py jobs.json OUTDIR [name-prefix]

Two processes, one after the other: the language model plans every track ("codes"), then the sound model plays
them. Both at once need about 12 GB of memory, which isn't there with a Unity editor open. Finished steps are
kept in OUTDIR, so a run that died picks up where it stopped.
"""
import json
import os
import shutil
import subprocess
import sys
import time

ACE = os.environ.get("ACE_ROOT", "D:/VoiceGen/ace/code")


class CodesTaken(Exception):
    """Raised by the stand-in sound model once the plan has been handed to it."""


class CodeCatcher:
    """Stands in for the sound model in the planning process and keeps what it is given."""

    def __init__(self):
        self.codes = None

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        return lambda *a, **k: None

    def prepare_seeds(self, batch, seed, use_random):
        seeds = [int(s) for s in str(seed).split(",")] if not isinstance(seed, list) else [int(s) for s in seed]
        return seeds, ",".join(map(str, seeds))

    def generate_music(self, audio_code_string=None, **kw):
        codes = audio_code_string
        self.codes = codes[0] if isinstance(codes, list) else codes
        raise CodesTaken()


def stage(which, jobs, out):
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ.setdefault("HF_HOME", "D:/VoiceGen/hf")
    sys.path.insert(0, ACE)
    os.chdir(ACE)
    from acestep.inference import GenerationConfig, GenerationParams, generate_music
    from acestep.llm_inference import LLMHandler

    llm = LLMHandler()
    if which == "plan":
        dit = CodeCatcher()
        print(llm.initialize(checkpoint_dir=ACE + "/checkpoints", lm_model_path="acestep-5Hz-lm-1.7B", backend="pt",
                             device="cuda", offload_to_cpu=True, dtype=None), flush=True)
    else:
        from acestep.handler import AceStepHandler
        dit = AceStepHandler()
        print(dit.initialize_service(project_root=ACE, config_path="acestep-v15-turbo", device="cuda",
                                     offload_to_cpu=True, offload_dit_to_cpu=True), flush=True)

    for job in jobs:
        job = dict(job)
        name, seed = job.pop("name"), job.pop("seed", 1)
        plan, wav, t = f"{out}/{name}.codes.txt", f"{out}/{name}.wav", time.time()
        if os.path.exists(plan if which == "plan" else wav):
            continue
        fixed = dict(instrumental=True, lyrics="[Instrumental]", timesignature="4", shift=3.0)
        fixed["thinking"] = which == "plan"
        if which == "play":
            fixed["audio_codes"] = open(plan, encoding="utf-8").read()
        config = GenerationConfig(batch_size=1, use_random_seed=False, seeds=[seed], audio_format="wav")
        r = generate_music(dit, llm, GenerationParams(**{**fixed, **job}), config, save_dir=out + "/tmp")
        if which == "plan":
            if not dit.codes:
                raise SystemExit(f"{name}: no plan came out: {getattr(r, 'error', None)}")
            with open(plan, "w", encoding="utf-8") as f:
                f.write(dit.codes)
            dit.codes = None
        elif r.success:
            shutil.move(r.audios[0]["path"], wav)
        else:
            raise SystemExit(f"{name} FAILED: {r.error} {r.status_message}")
        print(f"## {which} {name} {time.time() - t:.0f} s", flush=True)


def main():
    if sys.argv[1] in ("plan", "play"):
        stage(sys.argv[1], json.loads(os.environ["SAMARKAND_JOBS"]), sys.argv[2])
        return
    with open(sys.argv[1], encoding="utf-8") as f:
        jobs = json.load(f)
    out = os.path.abspath(sys.argv[2]).replace("\\", "/")
    prefix = sys.argv[3] if len(sys.argv) > 3 else ""
    jobs = [j for j in jobs if j["name"].startswith(prefix)]
    os.makedirs(out, exist_ok=True)
    env = {**os.environ, "SAMARKAND_JOBS": json.dumps(jobs), "PYTHONUTF8": "1"}
    for which, ext in (("plan", "codes.txt"), ("play", "wav")):
        # ACE-Step sometimes crashes while closing; what counts is whether the files are there.
        subprocess.run([sys.executable, os.path.abspath(__file__), which, out], env=env)
        missing = [j["name"] for j in jobs if not os.path.exists(f"{out}/{j['name']}.{ext}")]
        if missing:
            raise SystemExit(f"{which}: missing {', '.join(missing)}")


if __name__ == "__main__":
    main()
