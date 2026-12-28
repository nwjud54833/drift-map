// Sample the ticker before the decorative draw cap. Two consecutive poor
// windows distinguish sustained pressure from initial compilation or a pause.
export class FrameBudget {
  quality: "full" | "economy" | "static" = "full";
  private elapsed = 0;
  private frames = 0;
  private poor = 0;

  resetWindow() {
    this.elapsed = this.frames = this.poor = 0;
  }

  sample(deltaMs: number) {
    if (deltaMs <= 0 || !Number.isFinite(deltaMs)) return;
    this.elapsed += deltaMs;
    this.frames++;
    if (this.elapsed < 1250) return;
    const fps = this.frames * 1000 / this.elapsed;
    this.elapsed = this.frames = 0;
    this.poor = fps < (this.quality === "full" ? 38 : 24) ? this.poor + 1 : 0;
    if (this.poor < 2) return;
    this.poor = 0;
    this.quality = this.quality === "full" ? "economy" : "static";
  }
}
