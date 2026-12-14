const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { pipeline } = require("stream/promises");

const TMP_DIR = path.join(__dirname, "tmp");
const BIG_LOG = path.join(TMP_DIR, "big.log");
const BUFFER_GZ = path.join(TMP_DIR, "big-buffer.gz");
const STREAM_GZ = path.join(TMP_DIR, "big-stream.gz");

const TARGET_SIZE_MB = 55;
const TARGET_BYTES = TARGET_SIZE_MB * 1024 * 1024;

function getMemoryMb() {
  return (process.memoryUsage().rss / 1024 / 1024).toFixed(2);
}

async function generateBigLog() {
  await fs.promises.mkdir(TMP_DIR, { recursive: true });

  return new Promise((resolve, reject) => {
    const stream = fs.createWriteStream(BIG_LOG);
    let written = 0;
    let lineIndex = 0;

    stream.on("error", reject);
    stream.on("finish", resolve);

    function writeNext() {
      let canContinue = true;

      while (written < TARGET_BYTES && canContinue) {
        const line =
          `[${new Date().toISOString()}] #${lineIndex++} ` +
          "The quick brown fox jumps over the lazy dog. " +
          "Потоковая обработка данных в Node.js. 0123456789\n";

        written += Buffer.byteLength(line, "utf8");
        canContinue = stream.write(line);
      }

      if (written >= TARGET_BYTES) {
        stream.end();
        return;
      }

      if (!canContinue) {
        stream.once("drain", writeNext);
      } else {
        setImmediate(writeNext);
      }
    }

    writeNext();
  });
}

async function compressBuffered() {
  const memBefore = getMemoryMb();
  const start = performance.now();

  const buffer = await fs.promises.readFile(BIG_LOG);
  const compressed = zlib.gzipSync(buffer);
  await fs.promises.writeFile(BUFFER_GZ, compressed);

  const elapsed = ((performance.now() - start) / 1000).toFixed(3);
  const memAfter = getMemoryMb();

  return {
    mode: "Буферизация (readFile + gzipSync)",
    elapsed,
    memBefore,
    memAfter,
    size: compressed.length,
  };
}

async function compressStreamed() {
  const memBefore = getMemoryMb();
  const start = performance.now();

  await pipeline(
    fs.createReadStream(BIG_LOG),
    zlib.createGzip(),
    fs.createWriteStream(STREAM_GZ)
  );

  const elapsed = ((performance.now() - start) / 1000).toFixed(3);
  const memAfter = getMemoryMb();
  const stat = await fs.promises.stat(STREAM_GZ);

  return {
    mode: "Потоки (pipeline: createReadStream -> createGzip -> createWriteStream)",
    elapsed,
    memBefore,
    memAfter,
    size: stat.size,
  };
}

(async () => {
  try {
    console.log(`Генерация файла ~${TARGET_SIZE_MB} МБ...`);
    await generateBigLog();

    const logStat = await fs.promises.stat(BIG_LOG);
    console.log(
      `Создан ${path.basename(BIG_LOG)}: ${(logStat.size / 1024 / 1024).toFixed(2)} МБ\n`
    );

    const buffered = await compressBuffered();
    const streamed = await compressStreamed();

    console.log("=== Результаты замера ===\n");

    for (const result of [buffered, streamed]) {
      console.log(result.mode);
      console.log(`  Время: ${result.elapsed} с`);
      console.log(`  RSS до:    ${result.memBefore} МБ`);
      console.log(`  RSS после: ${result.memAfter} МБ`);
      console.log(
        `  Прирост RSS: ${(result.memAfter - result.memBefore).toFixed(2)} МБ`
      );
      console.log(
        `  Размер .gz: ${(result.size / 1024 / 1024).toFixed(2)} МБ\n`
      );
    }

    console.log(
      `Совпадение размеров .gz: ${buffered.size === streamed.size ? "ДА" : "НЕТ"}`
    );
  } catch (err) {
    console.error("Ошибка benchmark:", err);
    process.exit(1);
  }
})();