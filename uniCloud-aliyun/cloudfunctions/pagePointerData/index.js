'use strict';
const db = uniCloud.database();

exports.main = async (event) => {
  const { dataSetId, page = 0, pageSize = 200 } = event;
  if (!dataSetId) return { code: -1, msg: '缺少 dataSetId' };

  try {
    const res = await db.collection('pointer_data')
      .where({ dataSetId })
      .orderBy('seq', 'asc')   // ⭐ 按 seq 数字排序
      .skip(page * pageSize)
      .limit(pageSize)
      .get();

    return {
      code: 0,
      data: res.data,
      total: res.data.length
    };
  } catch (err) {
    console.error('pagePointerData error:', err);
    return { code: -1, msg: err.message };
  }
};