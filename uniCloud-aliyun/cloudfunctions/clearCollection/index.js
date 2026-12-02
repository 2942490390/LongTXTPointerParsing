'use strict';

const db = uniCloud.database();
const dbCmd = db.command;

exports.main = async (event) => {
  const {
    collectionName = 'pointer_data',
    dataSetId,          // 可选：只清空某个数据集
    confirm = false     // 必须传 true，防止误删
  } = event;

  if (!confirm) {
    return { code: -1, msg: '请传 confirm: true 确认清空' };
  }
  if (!collectionName) {
    return { code: -1, msg: '缺少 collectionName' };
  }

  try {
    const collection = db.collection(collectionName);

    let totalDeleted = 0;
    let round = 0;
    const MAX_ROUNDS = 500;

    while (round < MAX_ROUNDS) {
      round++;

      const where = dataSetId ? { dataSetId } : {};
      const res = await collection.where(where).limit(500).get();
      const list = res.data || [];
      if (list.length === 0) break;

      const ids = list.map(item => item._id);
      const delRes = await collection.where({
        _id: dbCmd.in(ids)
      }).remove();

      const deleted = delRes.deleted || 0;
      totalDeleted += deleted;

      console.log(`[clearCollection] 第 ${round} 轮，删除 ${deleted} 条，累计 ${totalDeleted}`);

      if (list.length < 500) break;
    }

    return {
      code: 0,
      msg: '清空完成',
      deleted: totalDeleted,
      rounds: round,
      collection: collectionName,
      dataSetId: dataSetId || null
    };
  } catch (err) {
    console.error('clearCollection error:', err);
    return { code: -1, msg: err.message };
  }
};