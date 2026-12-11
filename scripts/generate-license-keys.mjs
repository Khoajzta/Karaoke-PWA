import { createHash, randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const allowedMonths = new Set([1, 3, 6, 12]);
const batches = process.argv.slice(2).map((argument) => {
  const [monthText, countText] = argument.split(":");
  const months = Number(monthText);
  const count = Number(countText);
  if (!allowedMonths.has(months) || !Number.isInteger(count) || count < 1 || count > 1000) {
    throw new Error(`Tham số không hợp lệ: ${argument}. Dùng 1:10, 3:10, 6:10 hoặc 12:10 (tối đa 1000 key mỗi gói).`);
  }
  return { months, count };
});

if (batches.length === 0) {
  throw new Error("Cách dùng: node scripts/generate-license-keys.mjs 1:10 3:10 6:10 12:10");
}

const records = {};
const outputCodes = [];
for (const { months, count } of batches) {
  for (let index = 0; index < count; index += 1) {
    let code;
    let keyHash;
    do {
      const bytes = randomBytes(20);
      const characters = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
      code = characters.match(/.{1,5}/g).join("-");
      keyHash = createHash("sha256").update(code.replaceAll("-", "")).digest("hex");
    } while (records[keyHash]);

    records[keyHash] = { months };
    outputCodes.push({ months, code });
  }
}

const timestamp = new Date().toISOString().replaceAll(/[-:.]/g, "").replace("T", "-").replace("Z", "");
const filename = `license-keys-${timestamp}.json`;
await writeFile(filename, `${JSON.stringify(records, null, 2)}\n`, { flag: "wx" });

console.log(`Đã tạo ${outputCodes.length} key. JSON để nhập vào nhánh licenseKeys: ${filename}`);
console.log("Lưu danh sách key dưới đây để gửi cho người dùng; Firebase chỉ lưu bản băm:");
for (const { months, code } of outputCodes) console.log(`${months} tháng\t${code}`);
