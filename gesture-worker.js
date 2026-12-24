// ============================================================
// gesture-worker.js — 在 Web Worker 里跑 MediaPipe 手部识别
// 推理与 WebGL 渲染彻底解耦，主线程只负责 60fps 渲染与平滑插值
// 说明：MediaPipe 内部用 importScripts 加载 wasm 胶水，必须使用经典 Worker，
//       因此引入由 vision_bundle.mjs 转出的经典脚本 vision_bundle.classic.js
// ============================================================
importScripts("./vendor/mediapipe/vision_bundle.classic.js");
const { HandLandmarker, FilesetResolver } = self.TasksVision;

const GPU_INIT_TIMEOUT_MS = 6000;
const WASM_PATH = "./vendor/mediapipe/wasm";
const MODEL_PATH = "./hand_landmarker.task";

let landmarker = null;
let lastTimestamp = 0;

const opts = (delegate) => ({
  baseOptions: { modelAssetPath: MODEL_PATH, delegate },
  numHands: 2,
  runningMode: "VIDEO",
  minHandDetectionConfidence: 0.55,
  minHandPresenceConfidence: 0.55,
  minTrackingConfidence: 0.5,
});

async function createLandmarker() {
  const vision = await FilesetResolver.forVisionTasks(WASM_PATH);
  try {
    // GPU delegate 在部分机器上会长时间无响应，超时后回退 CPU
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`GPU 初始化超时（${GPU_INIT_TIMEOUT_MS}ms）`)), GPU_INIT_TIMEOUT_MS);
    });
    try {
      return await Promise.race([HandLandmarker.createFromOptions(vision, opts("GPU")), timeout]);
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    self.postMessage({ type: "progress", stage: "cpu-fallback" });
    // GPU 失败后重新获取 wasm 文件集，避免污染的 GPU 上下文
    const visionCpu = await FilesetResolver.forVisionTasks(WASM_PATH);
    return HandLandmarker.createFromOptions(visionCpu, opts("CPU"));
  }
}

const initPromise = createLandmarker().then((lm) => {
  landmarker = lm;
  self.postMessage({ type: "ready" });
}).catch((err) => {
  self.postMessage({ type: "init-error", message: String((err && err.message) || err) });
});

self.onmessage = async (e) => {
  const msg = e.data;
  if (!msg || msg.type !== "frame") return;
  const { id, bitmap, timestamp } = msg;
  try {
    await initPromise;
    if (!landmarker) {
      self.postMessage({ type: "frame-error", id });
      return;
    }
    const ts = Math.max(timestamp || 0, lastTimestamp + 1);
    lastTimestamp = ts;
    const res = landmarker.detectForVideo(bitmap, ts);
    self.postMessage({ type: "result", id, landmarks: (res && res.landmarks) || [] });
  } catch (err) {
    console.error("[gesture-worker] detect failed", err);
    self.postMessage({ type: "result", id, landmarks: [] });
  } finally {
    if (bitmap && typeof bitmap.close === "function") bitmap.close();
  }
};
