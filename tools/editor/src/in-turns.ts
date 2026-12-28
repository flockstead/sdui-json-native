// 長い計算を区切って回す。1 度に回すと、その間は押す・打つが効かない。React に触れない。

/** 続けて回す時間。これを過ぎたら、ほかの仕事（描く・押す・打つ）に譲る。 */
const TURN_MS = 12;

/** 区切らずに終わりまで回す。 */
export function finish<T>(steps: Generator<void, T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
  }
}

/** 少しずつ回し、合間にほかの仕事へ譲る。[stopped] が true になったら、途中でやめて null を返す。 */
export async function inTurns<T>(
  steps: Generator<void, T>,
  stopped: () => boolean = () => false,
  { now = () => performance.now(), rest = () => new Promise<void>((resolve) => void setTimeout(resolve, 0)) }: { now?(): number; rest?(): Promise<void> } = {},
): Promise<T | null> {
  for (let started = now(); ; ) {
    if (stopped()) return null;
    const step = steps.next();
    if (step.done === true) return step.value;
    if (now() - started < TURN_MS) continue;
    await rest();
    started = now();
  }
}
