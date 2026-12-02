'use strict';

const fs = require('fs');
const readline = require('readline');
const path = require('path');
const https = require('https');
const http = require('http');

const db = uniCloud.database();
const BATCH_SIZE = 500;
const PREVIEW_LIMIT = 100; // ⭐ 预览最多返回多少条

exports.main = async (event) => {
	const {
		fileID,
		collectionName = 'pointer_data',
		moduleKey = 'Sky-iOS-Gold',
		dataSetName = '',
		dataSetId,
		mode = 'create', // create / replace
		action = 'preview', // ⭐ preview = 只解析；save = 解析 + 入库
		saveToDB = false
	} = event;

	if (!fileID) return {
		code: -1,
		msg: '缺少 fileID'
	};

	const tmpPath = path.join('/tmp', `pointer_${Date.now()}.txt`);

	try {
		// 1. 下载文件
		await downloadFromCloud(fileID, tmpPath);

		// 2. 解析
		const result = await parsePointerFile(tmpPath, moduleKey);

		console.log(`[parsePointerTxt] action=${action}, 解析完成, matched=${result.entries.length}`);

		// 3. 预览模式：只返回数据，不入库
		if (action === 'preview') {
			// ⭐ 不再返回预览数组，只返回总数和缓存ID
			const cacheFileID = await cacheParseResult(result);

			try {
				fs.unlinkSync(tmpPath);
			} catch (e) {}

			return {
				code: 0,
				msg: '解析完成（未入库）',
				totalLines: result.totalLines,
				matched: result.entries.length, // 总条数
				cacheFileID, // 前端用这个分页拉
				fileID,
				moduleKey,
				dataSetName,
				dataSetId: dataSetId || null,
				mode
			};
		}

		// 4. 保存模式：先查缓存，命中就无需重新解析
		if (action === 'save') {
			let entries = result.entries;

			// ⭐ 如果有 cacheFileID，从缓存读取，不用重新解析
			const cacheFileID = event.cacheFileID;
			if (cacheFileID) {
				console.log('[parsePointerTxt] 命中缓存，从缓存读取');
				const cached = await loadCacheResult(cacheFileID);
				if (cached && cached.entries && cached.entries.length) {
					entries = cached.entries;
				}
			}

			const finalDataSetId = dataSetId || `ds_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
			const finalDataSetName = dataSetName || `数据集 ${new Date().toLocaleString()}`;
			let replacedCount = 0;

			// 替换模式：先清空旧数据
			if (mode === 'replace' && dataSetId) {
				const delRes = await db.collection(collectionName)
					.where({
						dataSetId
					})
					.remove();
				replacedCount = delRes.deleted || 0;
			}

			// 入库
			await saveBatch(collectionName, {
				fileID,
				moduleKey,
				dataSetId: finalDataSetId,
				dataSetName: finalDataSetName,
				entries
			});

			try {
				fs.unlinkSync(tmpPath);
			} catch (e) {}
			if (cacheFileID) await deleteCacheFile(cacheFileID);

			return {
				code: 0,
				msg: '入库完成',
				totalLines: result.totalLines,
				matched: entries.length,
				dataSetId: finalDataSetId,
				dataSetName: finalDataSetName,
				replacedCount
			};
		}

		return {
			code: -1,
			msg: '未知 action: ' + action
		};

	} catch (err) {
		console.error('parsePointerTxt error:', err);
		return {
			code: -1,
			msg: err.message
		};
	}
};

/* ============ 缓存：把解析结果存到 /tmp 或云存储 ============ */
async function cacheParseResult(result) {
	const tmpCache = path.join('/tmp', `cache_${Date.now()}.json`);
	fs.writeFileSync(tmpCache, JSON.stringify(result.entries), 'utf8'); // ⭐ 存全量
	const uploadRes = await uniCloud.uploadFile({
		cloudPath: `cache/parse_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.json`,
		fileContent: fs.readFileSync(tmpCache)
	});
	try {
		fs.unlinkSync(tmpCache);
	} catch (e) {}
	return uploadRes.fileID;
}

async function loadCacheResult(cacheFileID) {
	const tmpCache = path.join('/tmp', `load_${Date.now()}.json`);
	try {
		await downloadFromCloud(cacheFileID, tmpCache);
		const text = fs.readFileSync(tmpCache, 'utf8');
		try {
			fs.unlinkSync(tmpCache);
		} catch (e) {}
		return {
			entries: JSON.parse(text)
		};
	} catch (err) {
		console.error('[loadCacheResult]', err);
		return null;
	}
}

async function deleteCacheFile(cacheFileID) {
	try {
		await uniCloud.deleteFile({
			fileList: [cacheFileID]
		});
	} catch (e) {}
}

/* ============ 下载（同之前） ============ */
async function downloadFromCloud(fileIDOrUrl, savePath) {
	if (typeof fileIDOrUrl !== 'string' || !fileIDOrUrl) {
		throw new Error('fileID 非法');
	}
	if (/^https?:\/\//.test(fileIDOrUrl)) {
		return downloadUrl(fileIDOrUrl, savePath);
	}
	const res = await uniCloud.getTempFileURL({
		fileList: [fileIDOrUrl]
	});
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

/* ============ 解析（同之前） ============ */
async function parsePointerFile(filePath, moduleKey) {
	const json = {};
	const entries = [];
	let counter = 0;
	let totalLines = 0;
	let inHeader = true;

	const fileStream = fs.createReadStream(filePath, {
		encoding: 'utf8'
	});
	const rl = readline.createInterface({
		input: fileStream,
		crlfDelay: Infinity
	});

	for await (const rawLine of rl) {
		totalLines++;
		const line = rawLine.trim();
		if (!line) continue;

		if (inHeader) {
			if (/^\[\d+\]/.test(line)) inHeader = false;
			else continue;
		}

		const parsed = parseOneLine(line, moduleKey);
		if (!parsed) continue;

		counter++;
		const key = `${moduleKey}${counter}`;
		json[key] = [parsed.baseNum, parsed.offsetNums];
		
		entries.push({
		  key,
		  seq: parsed.seq,           // ⭐ 使用原始序号
		  module: moduleKey,
		  base: parsed.baseNum,
		  baseHex: parsed.baseHex,
		  offsets: parsed.offsetNums,
		  offsetsHex: parsed.offsetHexes,
		  fullPath: [parsed.baseNum, ...parsed.offsetNums],
		  rawLine: line
		});
	}

	return {
		json,
		entries,
		totalLines
	};
}

function parseOneLine(line, moduleKey) {
  // ⭐ 提取原始序号
  const seqMatch = line.match(/^\[(\d+)\]/);
  const seq = seqMatch ? parseInt(seqMatch[1], 10) : 0;

  const pathIdx = line.indexOf('Path:');
  if (pathIdx === -1) return null;
  const pathStr = line.slice(pathIdx + 5).trim();
  const segments = pathStr.split('->').map(s => s.trim());
  if (segments.length < 2) return null;

  const firstSeg = segments[0];
  const lb = firstSeg.indexOf('[');
  const rb = firstSeg.lastIndexOf(']');
  if (lb === -1 || rb === -1) return null;

  const inner = firstSeg.slice(lb + 1, rb);
  const plusIdx = inner.lastIndexOf('+');
  if (plusIdx === -1) return null;

  const modName = inner.slice(0, plusIdx);
  const baseHex = inner.slice(plusIdx + 1).trim();
  if (modName !== moduleKey) return null;

  const offsetHexes = [];
  for (let i = 1; i < segments.length; i++) {
    let seg = segments[i];
    if (seg.startsWith('+')) seg = seg.slice(1);
    seg = seg.trim();
    if (seg) offsetHexes.push(seg);
  }

  const baseNum = hexToNum(baseHex);
  const offsetNums = offsetHexes.map(hexToNum);

  if (!Number.isFinite(baseNum) || baseNum > Number.MAX_SAFE_INTEGER) return null;
  if (offsetNums.some(n => !Number.isFinite(n) || n > Number.MAX_SAFE_INTEGER)) return null;

  return { baseNum, baseHex, offsetNums, offsetHexes, seq };  // ⭐ 返回 seq
}

function hexToNum(hexStr) {
	if (typeof hexStr !== 'string') return NaN;
	let s = hexStr.trim();
	if (s.startsWith('0x') || s.startsWith('0X')) s = s.slice(2);
	if (!s) return NaN;
	if (!/^[0-9a-fA-F]+$/.test(s)) return NaN;
	return parseInt(s, 16);
}

/* ============ 批量入库（同之前） ============ */
async function saveBatch(collectionName, opts) {
  const { fileID, moduleKey, dataSetId, dataSetName, entries } = opts;

  let batch = [];
  for (const item of entries) {
    batch.push({
      ...item,
      fileID,
      moduleKey,
      dataSetId,
      dataSetName,
      parsedAt: Date.now()
    });

    if (batch.length >= BATCH_SIZE) {
      await db.collection(collectionName).add(batch);
      batch = [];
    }
  }
  if (batch.length) {
    await db.collection(collectionName).add(batch);
  }
}