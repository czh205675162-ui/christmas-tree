const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT) || 5173;
const ROOT = __dirname;
// 额外照片目录：项目同级的 ../img，映射为 /ext-photos/<文件名>
const EXT_PHOTO_DIR = path.resolve(ROOT, "..", "img");
const EXT_PHOTO_PREFIX = "/ext-photos/";
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".mp3": "audio/mpeg",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".wasm": "application/wasm",
  ".task": "application/octet-stream",
  ".tgz": "application/gzip",
};
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"]);

/** 扫描目录里的图片；url 前缀区分来源 */
function scanPhotosIn(dir, urlPrefix) {
  const out = [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return out; }
  for (const name of names) {
    const ext = path.extname(name).toLowerCase();
    if (!IMAGE_EXT.has(ext)) continue;
    const abs = path.join(dir, name);
    try {
      const st = fs.statSync(abs);
      if (!st.isFile()) continue;
      const base = name.replace(/\.[^.]+$/, "");
      // 哈希风格的长文件名不适合做相框标题，换成简短 label；比心三张给个可读标题
      const heart = /^heart-0?(\d+)$/i.exec(base);
      const title = /^[0-9a-f]{16,}$/i.test(base) ? "" : (heart ? `比心 · ${heart[1].padStart(2, "0")}` : base);
      out.push({
        name: title,
        url: urlPrefix + encodeURIComponent(name),   // 中文文件名安全编码
        mtime: st.mtimeMs,
      });
    } catch (e) { /* 跳过无法读取的文件 */ }
  }
  return out;
}

/** 扫描项目根目录 + 外部 img 目录的图片，作为「自动上树」的照片列表 */
function scanRootPhotos() {
  const out = [
    ...scanPhotosIn(ROOT, "/"),
    ...scanPhotosIn(EXT_PHOTO_DIR, EXT_PHOTO_PREFIX),
  ];
  // 按修改时间排序，先放的图在前面，顺序稳定
  out.sort((a, b) => a.mtime - b.mtime);
  return out;
}

const server = http.createServer((req, res) => {
  // 统一解码 URL（支持中文文件名），去掉查询串
  let urlPath;
  try { urlPath = decodeURIComponent((req.url || "/").split("?")[0]); }
  catch (e) { urlPath = req.url || "/"; }
  if (urlPath === "/") urlPath = "/index.html";

  // API：列出根目录图片
  if (urlPath === "/api/photos") {
    const body = JSON.stringify({ photos: scanRootPhotos() });
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(body);
    return;
  }

  // 静态文件：限制在根目录内，防止路径穿越
  const isExtPhoto = urlPath.startsWith(EXT_PHOTO_PREFIX);
  const baseDir = isExtPhoto ? EXT_PHOTO_DIR : ROOT;
  const relPath = isExtPhoto ? urlPath.slice(EXT_PHOTO_PREFIX.length) : "." + urlPath;
  const fp = path.resolve(baseDir, relPath);
  if (fp !== baseDir && !fp.startsWith(baseDir + path.sep)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("403 Forbidden");
    return;
  }
  const ext = path.extname(fp).toLowerCase();
  const ctype = MIME[ext] || "application/octet-stream";
  fs.readFile(fp, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("404 Not Found");
      return;
    }
    // 代码类资源不设强缓存，避免改完前端后浏览器仍执行旧版脚本
    const cacheable = [".wasm", ".task", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".mp3", ".flac", ".ogg", ".wav"].includes(ext);
    res.writeHead(200, {
      "Content-Type": ctype,
      "Cache-Control": cacheable ? "public, max-age=604800" : "no-cache",
    });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`✅ Server running at http://127.0.0.1:${PORT}`);
  const n = scanRootPhotos().length;
  console.log(`🖼️  根目录检测到 ${n} 张图片，将自动挂到树上`);
});
