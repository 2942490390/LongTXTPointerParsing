'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

exports.main = async (event) => {
  const { fileId, parts, partFileIDs, ext = 'txt' } = event;

  console.log('[mergeChunks] 开始, parts =', parts,
              'partFileIDs 数量 =', partFileIDs && partFileIDs.length);
  console.log('[mergeChunks] partFileIDs =', partFileIDs);

  if (!fileId || !parts || !Array.isArray(partFileIDs) || partFileIDs.length !== parts) {
    return { code: -1, msg: '参数不完整或 partFileIDs 长度不匹配' };
  }

  const tmpMerged = path.join('/tmp', `merged_${Date.now()}.${ext}`);
  const writeStream = fs.createWriteStream(tmpMerged);

  try {
    for (let i = 0; i < parts; i++) {
      const partRef = partFileIDs[i];
      const partTmp = path.join('/tmp', `part_${i}`);

      console.log(`[mergeChunks] 下载第 ${i} 片:`, partRef);
      await downloadFromCloud(partRef, partTmp);

      const buf = fs.readFileSync(partTmp);
      writeStream.write(buf);
      try { fs.unlinkSync(partTmp); } catch (e) {}
    }

    writeStream.end();

    await new Promise((resolve, reject) => {
      writeStream.on('finish', resolve);
      writeStream.on('error', reject);
    });

    console.log('[mergeChunks] 合并完成，文件大小 =', fs.statSync(tmpMerged).size);

    // ⭐ 用 Buffer 上传，不用 Stream
    const fileBuffer = fs.readFileSync(tmpMerged);
    const uploadRes = await uniCloud.uploadFile({
      cloudPath: `merged/${fileId}.${ext}`,
      fileContent: fileBuffer
    });

    try { fs.unlinkSync(tmpMerged); } catch (e) {}

    console.log('[mergeChunks] 上传完成:', uploadRes.fileID);

    return {
      code: 0,
      msg: '合并完成',
      fileID: uploadRes.fileID
    };
  } catch (err) {
    console.error('[mergeChunks] error:', err);
    return { code: -1, msg: err.message };
  }
};

/* =========================================================
 *  ⭐ 支持两种输入：http URL 或 cloud:// fileID
 * =======================================================*/
async function downloadFromCloud(fileIDOrUrl, savePath) {
  if (typeof fileIDOrUrl !== 'string' || !fileIDOrUrl) {
    throw new Error('fileID 非法: ' + JSON.stringify(fileIDOrUrl));
  }

  // 情况 A：http(s) URL 直接下载
  if (/^https?:\/\//.test(fileIDOrUrl)) {
    console.log('[downloadFromCloud] 直接下载 URL');
    return downloadUrl(fileIDOrUrl, savePath);
  }

  // 情况 B：cloud:// fileID
  console.log('[downloadFromCloud] 换临时 URL:', fileIDOrUrl);
  const res = await uniCloud.getTempFileURL({
    fileList: [fileIDOrUrl]
  });

  const item = res.fileList && res.fileList[0];
  if (!item || !item.tempFileURL) {
    throw new Error('获取临时下载地址失败：' + JSON.stringify(res));
  }

  const url = item.tempFileURL;
  if (!/^https?:\/\//.test(url)) {
    throw new Error('tempFileURL 非法: ' + url);
  }

  return downloadUrl(url, savePath);
}

function downloadUrl(url, savePath) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? https : http;
    client.get(url, (resp) => {
      if (resp.statusCode !== 200) {
        reject(new Error(`下载失败 HTTP ${resp.statusCode}`));
        return;
      }
      const ws = fs.createWriteStream(savePath);
      resp.pipe(ws);
      ws.on('finish', () => resolve(savePath));
      ws.on('error', reject);
    }).on('error', reject);
  });
}