'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

exports.main = async (event) => {
  const {
    cacheFileID,     // 缓存文件的云存储 ID
    page = 0,
    pageSize = 200
  } = event;

  if (!cacheFileID) {
    return { code: -1, msg: '缺少 cacheFileID' };
  }

  const tmpPath = path.join('/tmp', `cache_${Date.now()}.json`);

  try {
    // 1. 下载缓存文件
    await downloadFromCloud(cacheFileID, tmpPath);

    // 2. 读取并解析
    const text = fs.readFileSync(tmpPath, 'utf8');
    let arr;
    try {
      arr = JSON.parse(text);
    } catch (e) {
      throw new Error('缓存文件格式错误：' + e.message);
    }

    if (!Array.isArray(arr)) {
      throw new Error('缓存数据不是数组');
    }

    // 3. 分页
    const start = page * pageSize;
    const end = Math.min(start + pageSize, arr.length);
    const slice = arr.slice(start, end);

    // 4. 清理
    try { fs.unlinkSync(tmpPath); } catch (e) {}

    return {
      code: 0,
      total: arr.length,
      page,
      pageSize,
      start,
      end,
      data: slice
    };

  } catch (err) {
    console.error('readCachePage error:', err);
    return { code: -1, msg: err.message };
  }
};

/* ============ 下载 ============ */
async function downloadFromCloud(fileIDOrUrl, savePath) {
  if (typeof fileIDOrUrl !== 'string' || !fileIDOrUrl) {
    throw new Error('fileID 非法');
  }
  if (/^https?:\/\//.test(fileIDOrUrl)) {
    return downloadUrl(fileIDOrUrl, savePath);
  }
  const res = await uniCloud.getTempFileURL({ fileList: [fileIDOrUrl] });
  const item = res.fileList && res.fileList[0];
  if (!item || !item.tempFileURL) throw new Error('获取临时下载地址失败');
  return downloadUrl(item.tempFileURL, savePath);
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