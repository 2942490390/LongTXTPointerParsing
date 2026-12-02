# LongTXTPointerParsing

基于 uni-app（Vue 3）+ uniCloud 阿里云的长文本指针链解析工具：上传 TXT 文件 → 云端流式解析 → 虚拟滚动预览 → 批量入库 → 分页浏览与管理数据集。

完整的目录结构与各文件职责说明见 **[REMADE.md](./REMADE.md)**。

## 快速了解

- `pages/index/index.vue`：单页面应用，负责上传、预览、入库、数据集管理与虚拟滚动浏览。
- `uniCloud-aliyun/cloudfunctions/`：7 个云函数，其中 `parsePointerTxt` 为核心解析与入库逻辑。
- `uniCloud-aliyun/database/`：集合 schema 与 JQL 调试脚本。
- `static/index.html`：无需云端的浏览器演示页（mock 版）。
- `unpackage/dist/`：H5 构建产物。

## 使用前提

需在 HBuilderX 中关联 uniCloud 阿里云服务空间、创建 `pointer_data` 集合，并上传部署全部云函数。
