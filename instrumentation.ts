export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build") {
    const { startRescueWorker } = await import("./lib/rescue-worker");
    startRescueWorker();
  }
}
