'use strict';
const db = uniCloud.database();

exports.main = async (event) => {
  const { dataSetId } = event;
  if (!dataSetId) return { code: -1, msg: '缺少 dataSetId' };

  try {
    // 1. 删除 pointer_data 中该数据集的所有记录
    const res = await db.collection('pointer_data')
      .where({ dataSetId })
      .remove();

    // 2. 删除元数据表记录（如果用了）
    try {
      await db.collection('pointer_datasets').where({ dataSetId }).remove();
    } catch (e) {}

    return {
      code: 0,
      msg: '删除成功',
      removed: res.deleted || 0
    };
  } catch (err) {
    console.error('deleteDataSet error:', err);
    return { code: -1, msg: err.message };
  }
};