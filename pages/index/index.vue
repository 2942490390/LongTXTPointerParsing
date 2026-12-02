<template>
	<view class="container">
		<!-- ============ 1. 上传区域 ============ -->
		<view class="card">
			<view class="title">1. 上传 TXT 文件</view>

			<view class="field">
				<text class="label">数据集名称</text>
				<input class="input" v-model="dataSetName" :placeholder="`例如：${currentDate}光遇xxx指针数据`" />
			</view>

			<button @click="chooseFile">选择文件</button>
			<view v-if="file" class="info">
				已选：{{ file.name }}（{{ (file.size / 1024 / 1024).toFixed(2) }} MB）
			</view>

			<button :disabled="!file || uploading" @click="startUploadAndParse" style="margin-top: 16rpx;">
				{{ uploading ? '处理中...' : '上传并解析（仅预览）' }}
			</button>

			<view class="progress-wrap">
				<view class="progress-bar" :style="{ width: progress + '%' }"></view>
			</view>
			<view class="info">{{ statusText }}</view>
		</view>

		<!-- ============ 2. 解析预览（虚拟滚动） ============ -->
		<view v-if="previewTotal > 0" class="card">
			<view class="title">
				2. 解析预览（共 {{ previewTotal }} 条）
				<button size="mini" style="float: right;" @click="cancelPreview">取消</button>
			</view>

			<view class="preview-info">
				文件：{{ pendingFileName }}<br />
				名称：{{ pendingDataSetName }}
			</view>

			<!-- ⭐ 虚拟滚动容器 -->
			<scroll-view class="vscroll" scroll-y :style="{ height: VSCROLL_HEIGHT + 'px' }" @scroll="onPreviewScroll">
				<view :style="{ height: previewPaddingTop + 'px' }"></view>

				<view v-for="item in previewVisibleItems" :key="item.key" class="row">
				    <text class="key" @click="copyRow(item)">
				        📋{{ item.key }}:
				    </text>
				    <text class="val">
				        [{{ item.baseHex }},
				        [{{ item.offsetsHex.join(', ') }}]]
				    </text>
				</view>

				<view :style="{ height: previewPaddingBottom + 'px' }"></view>

				<view v-if="previewLoading" class="loading">加载中...</view>
			</scroll-view>

			<view class="info">
				已渲染 {{ previewStartIndex + 1 }} - {{ previewEndIndex }} 条
			</view>

			<view class="actions">
				<button class="btn-primary" @click="saveToDB" :disabled="saving">
					{{ saving ? '保存中...' : '💾 保存到数据库' }}
				</button>
				<button class="btn-ghost" @click="cancelPreview">取消</button>
			</view>
		</view>

		<!-- ============ 3. 远程数据集列表 ============ -->
		<view class="card">
			<view class="title">
				3. 远程数据集
				<button size="mini" style="float: right; margin-left: 8rpx;" @click="loadDataSets">刷新</button>
				<button size="mini" style="float: right; background: #f56c6c; color: #fff;"
					@click="clearAllData">清空全部</button>
			</view>

			<view v-if="!dataSets.length" class="info">暂无数据集</view>

			<view v-for="ds in dataSets" :key="ds.dataSetId" class="ds-item">
				<view class="ds-info">
					<view class="ds-name">{{ ds.dataSetName }}</view>
					<view class="ds-meta">{{ ds.count }} 条 · {{ formatTime(ds.createdAt) }}</view>
				</view>
				<view class="ds-actions">
					<button size="mini" @click="viewDataSet(ds)">查看</button>
					<button size="mini" @click="deleteDataSet(ds)">删除</button>
				</view>
			</view>
		</view>

		<!-- ============ 4. 虚拟滚动查看 ============ -->
		<view v-if="currentDataSet" class="card">
			<view class="title">
				{{ currentDataSet.dataSetName }}（{{ totalCount }} 条）
				<button size="mini" style="float: right;" @click="closeViewer">关闭</button>
			</view>

			<scroll-view class="vscroll" scroll-y :style="{ height: VSCROLL_HEIGHT + 'px' }" @scroll="onScroll">
				<view :style="{ height: paddingTop + 'px' }"></view>
				<view v-for="item in visibleItems" :key="item._id" class="row">
				    <text class="key" @click="copyRow(item)">
				        📋{{ item.key }}:
				    </text>
				    <text class="val">[{{ item.baseHex }}, [{{ item.offsetsHex.join(', ') }}]]</text>
				</view>
				<view :style="{ height: paddingBottom + 'px' }"></view>
			</scroll-view>

			<view class="info">已渲染 {{ startIndex + 1 }} - {{ endIndex }} 条</view>
		</view>
	</view>
</template>

<script>
	const ROW_HEIGHT = 60;
	const VIEWPORT_ROWS = 20;
	const PAGE_SIZE = 200;
	const VSCROLL_HEIGHT = 600;

	export default {
		data() {
			return {
				// 上传
				file: null,
				dataSetName: '',
				uploading: false,
				progress: 0,
				statusText: '',

				// 预览
				previewData: {},
				previewKeys: [],

				pendingFileName: '',
				pendingDataSetName: '',
				pendingFileID: '', // ⭐ 云存储 fileID
				pendingCacheFileID: '', // ⭐ 解析结果缓存 ID
				saving: false,
				// ⭐ 预览专用虚拟滚动
				previewTotal: 0, // 总条数
				previewItems: [], // 已加载的数据
				previewLoadedPages: 0, // 已加载页数
				previewLoading: false, // 加载中标志
				previewStartIndex: 0, // 可视区起始索引

				// 数据集列表
				dataSets: [],

				// 虚拟滚动
				currentDataSet: null,
				totalCount: 0,
				items: [],
				loadedPages: 0,
				loading: false,
				startIndex: 0,

				VSCROLL_HEIGHT,
			};
		},

		computed: {
			currentDate() {
				const now = new Date();
				return `${now.getFullYear()}/${now.getMonth() + 1}/${now.getDate()}`;
			},
			previewEndIndex() {
				return Math.min(this.previewStartIndex + VIEWPORT_ROWS, this.previewItems.length);
			},
			previewVisibleItems() {
				return this.previewItems.slice(this.previewStartIndex, this.previewEndIndex);
			},
			previewPaddingTop() {
				return this.previewStartIndex * ROW_HEIGHT;
			},
			previewPaddingBottom() {
				return Math.max(0, this.previewTotal - this.previewEndIndex) * ROW_HEIGHT;
			},
			endIndex() {
				return Math.min(this.startIndex + VIEWPORT_ROWS, this.items.length);
			},
			visibleItems() {
				return this.items.slice(this.startIndex, this.endIndex);
			},
			paddingTop() {
				return this.startIndex * ROW_HEIGHT;
			},
			paddingBottom() {
				const total = this.totalCount || this.items.length;
				return Math.max(0, total - this.endIndex) * ROW_HEIGHT;
			},
		},

		onLoad() {
			this.loadDataSets();
		},

		methods: {
			/* ---------------- ⭐ 点击 key 复制 val ---------------- */
			copyRow(item) {
			  if (!item) return;
			
			  // 拼装要复制的字符串
			  // 格式：[baseHex, [offsetsHex1, offsetsHex2, ...]]
			  const base = item.baseHex || '0x0';
			  const offsets = Array.isArray(item.offsetsHex)
			    ? item.offsetsHex.join(', ')
			    : '';
			  const text = `[${base}, [${offsets}]]`;
			
			  // ⭐ 使用 uni-app 官方剪贴板 API（全平台支持）
			  uni.setClipboardData({
			    data: text,
			    success: () => {
			      // 部分平台会自动弹 toast，但为了统一体验，我们自己弹
			      uni.showToast({
			        title: '已复制',
			        icon: 'success',
			        duration: 800
			      });
			    },
			    fail: (err) => {
			      console.error('[copyRow] 复制失败:', err);
			      uni.showToast({
			        title: '复制失败',
			        icon: 'none'
			      });
			    }
			  });
			},
			onPreviewScroll(e) {
				if (!this.pendingCacheFileID) return;

				const scrollTop = e.detail.scrollTop;

				// 计算可视起始索引
				const startIdx = Math.floor(scrollTop / ROW_HEIGHT);
				if (startIdx !== this.previewStartIndex) {
					this.previewStartIndex = startIdx;
				}

				// 预加载下一页
				const loadedBottom = this.previewItems.length * ROW_HEIGHT;
				if (scrollTop + VSCROLL_HEIGHT > loadedBottom - 500) {
					this.loadPreviewPage(this.previewLoadedPages);
				}
			},
			/* ---------------- 工具 ---------------- */
			toHex(n) {
				if (typeof n !== 'number' || !Number.isFinite(n)) return '0x0';
				return '0x' + n.toString(16).toUpperCase();
			},
			toHexArr(arr) {
				if (!Array.isArray(arr)) return [];
				return arr.map(n => this.toHex(n));
			},
			formatTime(ts) {
				if (!ts) return '-';
				const d = new Date(ts);
				return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ` +
					`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
			},

			/* ---------------- 1. 选择文件 ---------------- */
			chooseFile() {
				// #ifdef H5
				const input = document.createElement('input');
				input.type = 'file';
				input.accept = '.txt';
				input.onchange = (e) => {
					const f = e.target.files[0];
					if (f) this.file = f;
				};
				input.click();
				// #endif

				// #ifndef H5
				uni.chooseFile({
					count: 1,
					extension: ['.txt'],
					success: (res) => {
						const f = res.tempFiles[0];
						this.file = {
							name: f.name,
							size: f.size,
							path: f.path
						};
					}
				});
				// #endif
			},

			async startUploadAndParse() {
				if (!this.file) return;
				if (!this.dataSetName.trim()) {
					uni.showToast({
						title: '请填写数据集名称',
						icon: 'none'
					});
					return;
				}

				this.uploading = true;
				this.progress = 0;
				this.statusText = '上传中...';

				try {
					// ---------- 上传 ----------
					const cloudPath = `uploads/${Date.now()}_${this.file.name}`;
					let uploadRes;

					// #ifdef H5
					const blobUrl = URL.createObjectURL(this.file);
					try {
						uploadRes = await new Promise((resolve, reject) => {
							uniCloud.uploadFile({
								cloudPath,
								filePath: blobUrl,
								success: resolve,
								fail: reject
							});
						});
					} finally {
						URL.revokeObjectURL(blobUrl);
					}
					// #endif

					// #ifndef H5
					uploadRes = await new Promise((resolve, reject) => {
						uniCloud.uploadFile({
							cloudPath,
							filePath: this.file.path,
							success: resolve,
							fail: reject
						});
					});
					// #endif

					if (!uploadRes || !uploadRes.fileID) {
						throw new Error('上传失败：' + JSON.stringify(uploadRes));
					}

					this.progress = 50;
					this.statusText = '云端解析中...';

					// ---------- 解析（preview 模式，不返回 data） ----------
					const parseRes = await uniCloud.callFunction({
						name: 'parsePointerTxt',
						data: {
							fileID: uploadRes.fileID,
							collectionName: 'pointer_data',
							moduleKey: 'Sky-iOS-Gold',
							dataSetName: this.dataSetName.trim(),
							action: 'preview',
							saveToDB: false
						}
					});

					if (parseRes.result.code !== 0) {
						throw new Error(parseRes.result.msg);
					}

					// ---------- 记录元数据 ----------
					this.pendingFileName = this.file.name;
					this.pendingDataSetName = this.dataSetName.trim();
					this.pendingFileID = uploadRes.fileID;
					this.pendingCacheFileID = parseRes.result.cacheFileID;
					this.previewTotal = parseRes.result.matched; // ⭐ 总条数
					this.previewItems = [];
					this.previewLoadedPages = 0;
					this.previewStartIndex = 0;

					// ---------- 主动拉第一页 ----------
					await this.loadPreviewPage(0);

					this.progress = 100;
					this.statusText = `解析完成 ✅ 共 ${this.previewTotal} 条，请预览后保存`;

					this.file = null;

				} catch (err) {
					console.error('[startUploadAndParse]', err);
					this.statusText = '失败：' + (err.message || JSON.stringify(err));
				} finally {
					this.uploading = false;
				}
			},

			/* ---------------- 3. 保存到数据库 ---------------- */
			async saveToDB() {
				if (!this.pendingFileID) return;
				this.saving = true;
				try {
					const res = await uniCloud.callFunction({
						name: 'parsePointerTxt',
						data: {
							fileID: this.pendingFileID,
							collectionName: 'pointer_data',
							moduleKey: 'Sky-iOS-Gold',
							dataSetName: this.pendingDataSetName,
							action: 'save',
							cacheFileID: this.pendingCacheFileID, // ⭐ 命中缓存
							saveToDB: true,
							mode: 'create'
						}
					});

					if (res.result.code !== 0) throw new Error(res.result.msg);
					uni.showToast({
						title: `已保存 ${res.result.matched} 条`,
						icon: 'success'
					});

					this.cancelPreview();
					await this.loadDataSets();
				} catch (err) {
					console.error('[saveToDB]', err);
					uni.showToast({
						title: '保存失败：' + err.message,
						icon: 'none'
					});
				} finally {
					this.saving = false;
				}
			},

			cancelPreview() {
				this.previewItems = [];
				this.previewTotal = 0;
				this.previewLoadedPages = 0;
				this.previewStartIndex = 0;
				this.previewLoading = false;
				this.pendingFileName = '';
				this.pendingDataSetName = '';
				this.pendingFileID = '';
				this.pendingCacheFileID = '';
				this.dataSetName = '';
				this.statusText = '';
				this.progress = 0;
			},

			/* ---------------- 4. 数据集列表 ---------------- */
			async loadDataSets() {
				try {
					const res = await uniCloud.callFunction({
						name: 'listDataSets',
						data: {
							page: 0,
							pageSize: 100
						}
					});
					if (res.result.code === 0) {
						this.dataSets = res.result.data || [];
					}
				} catch (err) {
					console.error('[loadDataSets]', err);
				}
			},

			async deleteDataSet(ds) {
				const confirmed = await new Promise(resolve => {
					uni.showModal({
						title: '确认删除',
						content: `确定删除「${ds.dataSetName}」及其 ${ds.count} 条记录吗？`,
						success: r => resolve(r.confirm)
					});
				});
				if (!confirmed) return;

				try {
					uni.showLoading({
						title: '删除中...'
					});
					const res = await uniCloud.callFunction({
						name: 'deleteDataSet',
						data: {
							dataSetId: ds.dataSetId
						}
					});
					uni.hideLoading();

					if (res.result.code === 0) {
						uni.showToast({
							title: '已删除',
							icon: 'success'
						});
						if (this.currentDataSet && this.currentDataSet.dataSetId === ds.dataSetId) {
							this.currentDataSet = null;
						}
						await this.loadDataSets();
					} else {
						uni.showToast({
							title: res.result.msg,
							icon: 'none'
						});
					}
				} catch (err) {
					uni.hideLoading();
					console.error('[deleteDataSet]', err);
					uni.showToast({
						title: '删除失败：' + err.message,
						icon: 'none'
					});
				}
			},

			async clearAllData() {
				const confirmed = await new Promise(resolve => {
					uni.showModal({
						title: '⚠️ 危险操作',
						content: '确定清空 pointer_data 集合的【全部】数据吗？',
						confirmColor: '#f56c6c',
						success: r => resolve(r.confirm)
					});
				});
				if (!confirmed) return;

				try {
					uni.showLoading({
						title: '清空中...',
						mask: true
					});
					const res = await uniCloud.callFunction({
						name: 'clearCollection',
						data: {
							collectionName: 'pointer_data',
							confirm: true
						}
					});
					uni.hideLoading();

					if (res.result.code === 0) {
						uni.showModal({
							title: '清空完成',
							content: `共删除 ${res.result.deleted} 条`,
							showCancel: false
						});
						this.dataSets = [];
						this.currentDataSet = null;
						await this.loadDataSets();
					} else {
						uni.showToast({
							title: res.result.msg,
							icon: 'none'
						});
					}
				} catch (err) {
					uni.hideLoading();
					uni.showToast({
						title: '失败：' + err.message,
						icon: 'none'
					});
				}
			},

			/* ---------------- 5. 虚拟滚动 ---------------- */
			async viewDataSet(ds) {
				if (!ds || !ds.dataSetId) return;
				this.currentDataSet = ds;
				this.items = [];
				this.loadedPages = 0;
				this.startIndex = 0;
				this.totalCount = ds.count;
				await this.loadPage(0);
			},
			async loadPreviewPage(pageIndex) {
				if (this.previewLoading) return;
				if (pageIndex > 0 && this.previewItems.length >= this.previewTotal) return;

				this.previewLoading = true;
				try {
					const res = await uniCloud.callFunction({
						name: 'readCachePage',
						data: {
							cacheFileID: this.pendingCacheFileID,
							page: pageIndex,
							pageSize: PAGE_SIZE // 200
						}
					});

					if (res.result.code !== 0) {
						throw new Error(res.result.msg);
					}

					const list = res.result.data || [];
					this.previewItems = pageIndex === 0 ? list : this.previewItems.concat(list);
					this.previewLoadedPages = pageIndex + 1;

					console.log(
						`[loadPreviewPage] page=${pageIndex}, loaded=${list.length}, total=${this.previewItems.length}`
					);
				} catch (err) {
					console.error('[loadPreviewPage]', err);
					uni.showToast({
						title: '加载失败：' + err.message,
						icon: 'none'
					});
				} finally {
					this.previewLoading = false;
				}
			},

			async loadPage(pageIndex) {
				if (!this.currentDataSet || !this.currentDataSet.dataSetId) return;
				if (this.loading) return;
				if (pageIndex > 0 && this.items.length >= this.totalCount) return;

				this.loading = true;
				try {
					const res = await uniCloud.callFunction({
						name: 'pagePointerData',
						data: {
							dataSetId: this.currentDataSet.dataSetId,
							page: pageIndex,
							pageSize: PAGE_SIZE
						}
					});
					if (res.result.code !== 0) throw new Error(res.result.msg);

					const list = res.result.data || [];
					this.items = pageIndex === 0 ? list : this.items.concat(list);
					this.loadedPages = pageIndex + 1;
				} catch (err) {
					console.error('[loadPage]', err);
					uni.showToast({
						title: '加载失败：' + err.message,
						icon: 'none'
					});
				} finally {
					this.loading = false;
				}
			},

			onScroll(e) {
				if (!this.currentDataSet || !this.currentDataSet.dataSetId) return;
				const scrollTop = e.detail.scrollTop;
				const startIdx = Math.floor(scrollTop / ROW_HEIGHT);
				if (startIdx !== this.startIndex) this.startIndex = startIdx;

				const loadedBottom = this.items.length * ROW_HEIGHT;
				if (scrollTop + VSCROLL_HEIGHT > loadedBottom - 500) {
					this.loadPage(this.loadedPages);
				}
			},

			closeViewer() {
				this.currentDataSet = null;
				this.items = [];
				this.startIndex = 0;
			},
		}
	};
</script>

<style>
	.container {
		background: #f5f6f8;
		min-height: 100vh;
	}

	.card {
		background: #fff;
		border-radius: 12rpx;
		padding: 8rpx;
		margin-bottom: 20rpx;
	}

	.title {
		font-size: 30rpx;
		font-weight: bold;
		margin-bottom: 16rpx;
	}

	.info {
		font-size: 24rpx;
		color: #666;
		margin-top: 12rpx;
		word-break: break-all;
	}

	.field {
		margin: 16rpx 0;
	}

	.label {
		font-size: 26rpx;
		color: #444;
		display: block;
		margin-bottom: 8rpx;
	}

	.input {
		border: 1rpx solid #d5d9e0;
		border-radius: 8rpx;
		padding: 12rpx 16rpx;
		font-size: 26rpx;
	}

	.progress-wrap {
		height: 16rpx;
		background: #e9edf5;
		border-radius: 8rpx;
		overflow: hidden;
		margin-top: 16rpx;
	}

	.progress-bar {
		height: 100%;
		background: #2a6df4;
		transition: width 0.2s;
	}

	.preview-info {
		font-size: 24rpx;
		color: #666;
		margin-bottom: 12rpx;
	}

	.preview-scroll {
		background: #fafbfc;
		border-radius: 8rpx;
		padding: 12rpx;
	}

	.actions {
		display: flex;
		gap: 16rpx;
		margin-top: 16rpx;
	}

	.btn-primary {
		flex: 1;
		background: #2a6df4;
		color: #fff;
	}

	.btn-ghost {
		flex: 1;
		background: #eef2fb;
		color: #2a6df4;
	}

	.ds-item {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 16rpx 0;
		border-bottom: 1rpx solid #eee;
	}

	.ds-info {
		flex: 1;
	}

	.ds-name {
		font-size: 28rpx;
		font-weight: 500;
	}

	.ds-meta {
		font-size: 22rpx;
		color: #999;
		margin-top: 4rpx;
	}

	.ds-actions button {
		margin-left: 8rpx;
	}

	.vscroll {
		background: #fafbfc;
		border-radius: 8rpx;
	}

	.row {
		padding: 0rpx;
		border-bottom: 1rpx solid #eef0f3;
		font-size: 22rpx;
		height: 60rpx;
		line-height: 60rpx;
		box-sizing: border-box;
	}

	.key {
		color: #2a6df4;
		font-weight: bold;
	}

	.val {
		color: #333;
		word-break: break-all;
	}
</style>