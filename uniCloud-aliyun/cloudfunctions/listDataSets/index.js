'use strict';
const db = uniCloud.database();
const dbCmd = db.command;

exports.main = async (event) => {
	const {
		page = 0, pageSize = 50
	} = event;

	try {
		// 统计每个数据集的文件数量
		const countRes = await db.collection('pointer_data')
			.aggregate()
			.group({
				_id: '$dataSetId',
				count: dbCmd.aggregate.sum(1),
				name: dbCmd.aggregate.first('$dataSetName'),
				createdAt: dbCmd.aggregate.min('$parsedAt')
			})
			.sort({
				createdAt: -1
			})
			.skip(page * pageSize)
			.limit(pageSize)
			.end();

		return {
			code: 0,
			data: countRes.data
				.filter(item => item._id) // ⭐ 过滤掉 _id 为空的
				.map(item => ({
					dataSetId: item._id,
					dataSetName: item.name || '(未命名)',
					count: item.count,
					createdAt: item.createdAt
				}))
		};
	} catch (err) {
		console.error('listDataSets error:', err);
		return {
			code: -1,
			msg: err.message
		};
	}
};