import { THRALL_TUNING } from '../balance';
import { t } from '../i18n';
import type { World } from '../world/world';
import { Entity } from './entity';
import type { Human } from './human';

/**
 * A villager the monster killed, back on its feet and on the monster's side — the
 * Contagion card (`raiseThrall`).
 *
 * Deliberately not a `Combatant`: humans never fight back against one, nothing heals
 * or statuses it, and it never dies except by running out of time. It is a short,
 * cheap burst of extra killing that spreads — a thrall's kill can raise another —
 * which is the point: by the end of a good room the screen should be crawling.
 */
export class Thrall extends Entity {
  private life: number;
  private readonly damage: number;
  private target: Human | null = null;
  private retarget = 0;
  private cooldown = 0;
  private facing = 0;

  constructor(x: number, y: number, damage: number) {
    super();
    this.x = x;
    this.y = y;
    this.faction = 'monster';
    this.radius = THRALL_TUNING.radius;
    this.life = THRALL_TUNING.lifetime;
    this.damage = damage;
  }

  override update(dt: number, world: World): void {
    this.age += dt;
    this.life -= dt;
    if (this.life <= 0) {
      world.particles.emit({
        count: 6,
        x: this.x,
        y: this.y,
        color: '#4a2a4f',
        shape: 'blob',
        speed: [20, 80],
        size: [2, 4],
        life: [0.3, 0.6],
      });
      this.alive = false;
      return;
    }
    if (this.cooldown > 0) this.cooldown -= dt;

    this.retarget -= dt;
    if (this.retarget <= 0 || !this.target?.alive || this.target.untargetable) {
      this.retarget = 0.35;
      this.target = world.nearestHuman(this.x, this.y, THRALL_TUNING.seekRange, false);
    }

    const target = this.target;
    if (!target) {
      this.vx *= 0.9;
      this.vy *= 0.9;
    } else {
      const dx = target.x - this.x;
      const dy = target.y - this.y;
      const d = Math.hypot(dx, dy) || 1;
      this.facing = Math.atan2(dy, dx);
      const reach = this.radius + target.radius + 4;
      if (d > reach) {
        this.vx = (dx / d) * THRALL_TUNING.speed;
        this.vy = (dy / d) * THRALL_TUNING.speed;
      } else {
        this.vx = 0;
        this.vy = 0;
        if (this.cooldown <= 0) {
          this.cooldown = THRALL_TUNING.attackCooldown;
          target.takeDamage(
            {
              packets: [{ type: 'physical', amount: this.damage }],
              sourceLabel: t('effect.thrall'),
              kind: 'attack',
              knockback: 60,
              dirX: dx,
              dirY: dy,
              dodgeable: false,
            },
            world,
            world.monster,
          );
        }
      }
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    world.collideWithWorld(this);
  }

  override draw(ctx: CanvasRenderingContext2D): void {
    const fade = Math.min(1, this.life / 0.8) * Math.min(1, this.age / 0.25);
    const bob = Math.sin(this.age * 14) * 1.2;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(this.x, this.y + bob);

    // A hunched, sickly figure: the villager it was, wrong-coloured.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, this.radius * 0.9, this.radius, this.radius * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5b3f63';
    ctx.beginPath();
    ctx.arc(0, 0, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a2440';
    ctx.beginPath();
    ctx.arc(Math.cos(this.facing) * 3, Math.sin(this.facing) * 3 - 4, this.radius * 0.6, 0, Math.PI * 2);
    ctx.fill();
    // Eyes: the only bright thing on it, so a swarm reads at a glance.
    ctx.fillStyle = '#b6ff7a';
    const ex = Math.cos(this.facing) * 5;
    const ey = Math.sin(this.facing) * 5 - 4;
    ctx.fillRect(ex - 2.5, ey - 1, 2, 2);
    ctx.fillRect(ex + 0.5, ey - 1, 2, 2);
    ctx.restore();
  }
}
