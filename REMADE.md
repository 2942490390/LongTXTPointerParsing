# LongTXTPointerParsing — 项目目录结构说明

本文档根据仓库实际目录结构逐层说明各文件与目录的职责，方便快速理解项目组成与数据流向。

## 一、项目定位

这是一个基于 **uni-app（Vue 3） + uniCloud（阿里云）** 的工具型应用，用于：

1. 上传较大的 iOS 指针链 / 内存路径 TXT 文件；
2. 在云端逐行流式解析出「模块基址 + 偏移链」结构；
3. 先以虚拟滚动方式预览解析结果，确认后再批量入库；
4. 对已入库的数据集进行分页浏览、删除与清空。

`manifest.json` 中应用名为 `game`，appid 为 `__UNI__7640F81`；`pages.json` 中的页面标题为「ios指针链上传解析」。本仓库以核心能力命名为 `LongTXTPointerParsing`。

---

## 二、目录树总览

```
LongTXTPointerParsing/
├── App.vue                          # 应用根组件（全局样式）
├── main.js                          # Vue 2 / Vue 3 双模式启动入口
├── index.html                       # H5 平台 HTML 模板
├── manifest.json                    # 应用配置：名称、appid、版本、各端打包配置
├── pages.json                       # 页面路由与窗口样式（唯一页面 pages/index/index）
├── uni.scss                         # uni-app 内置 SCSS 变量
├── uni.promisify.adaptor.js         # 回调式 uni API 自动转 Promise 的拦截器
├── .gitignore                       # Git 忽略规则（原文件内容为占位符 " "）
├── .hbuilderx/
│   └── launch.json                  # HBuilderX 的 uniCloud 本地调试配置（provider: aliyun）
├── pages/
│   └── index/
│       └── index.vue                # 主页面：上传、预览、入库、数据集管理、虚拟滚动查看
├── static/
│   ├── index.html                   # 独立浏览器 Demo：分片上传 + 正则解析（mock 版）
│   └── logo.png                     # 应用图标
├── uniCloud-aliyun/
│   ├── cloudfunctions/              # 7 个云函数，后端全部逻辑在此
│   │   ├── parsePointerTxt/         # 核心：下载 TXT、逐行解析、预览缓存、批量入库
│   │   ├── readCachePage/           # 分页读取预览缓存 JSON
│   │   ├── pagePointerData/         # 分页读取数据库中的指针数据
│   │   ├── listDataSets/            # 聚合统计数据集列表
│   │   ├── deleteDataSet/           # 删除指定数据集
│   │   ├── clearCollection/         # 分批清空集合（需 confirm: true）
│   │   └── mergeChunks/             # 合并分片上传的文件并回传云存储
│   │       └── mergeChunks.param.json  # 云函数本地运行参数模板
│   └── database/                    # 数据库集合 schema 与调试脚本
│       ├── pointer_data.schema.json
│       ├── upload_record.schema.json
│       └── JQL查询.jql
├── unpackage/
│   └── dist/
│       ├── build/web/               # H5 构建产物（index.html + assets/*.js|css + static/logo.png）
│       └── cache/.vite/deps/        # Vite 依赖预构建缓存（_metadata.json、package.json）
├── REMADE.md                        # 本文档：按目录结构解释项目
└── README.md                        # GitHub 首页简介（指向 REMADE.md）
```

---

## 三、根目录文件职责

| 文件 | 作用 |
| --- | --- |
| `App.vue` | 应用根组件，仅设置全局 `html { font-size: 62.5% }`。 |
| `main.js` | 通过 `// #ifdef VUE3` / `// #ifndef VUE3` 条件编译，同时兼容 Vue 3（`createSSRApp`）与 Vue 2。 |
| `index.html` | H5 入口模板，含 viewport 适配脚本与 `#app` 挂载点。 |
| `pages.json` | 注册唯一页面 `pages/index/index`，标题「ios指针链上传解析」，H5 背景色 `#F8F8F8`。 |
| `manifest.json` | 应用标识与版本；包含 app-plus / mp-weixin 等多端打包配置，声明 `vueVersion: "3"`。 |
| `uni.scss` | uni-app 标准 SCSS 变量（颜色、字号、间距、圆角等）。 |
| `uni.promisify.adaptor.js` | 拦截器：把 `(err, res)` 回调风格的 uni API 返回值统一包装为 Promise。 |
| `.hbuilderx/launch.json` | 指定 uniCloud 调试 provider 为 `aliyun`，H5 使用远程运行方式。 |

---

## 四、前端页面 `pages/index/index.vue`

页面按功能分为四个卡片区域：

1. **上传 TXT 文件** — 输入数据集名称，选择 `.txt` 文件（H5 用原生 `input`，其他端用 `uni.chooseFile`），上传到云存储 `uploads/<时间戳>_<文件名>`，随后调用 `parsePointerTxt`（`action: 'preview'`）。
2. **解析预览** — 云端返回 `matched` 总数和 `cacheFileID`，前端通过 `readCachePage` 按 200 条/页拉取，使用**虚拟滚动**（行高 60px、视口 20 行）渲染，避免长列表卡顿；点击 key 可复制 `[baseHex, [offset1, offset2, ...]]` 到剪贴板。
3. **远程数据集** — 调用 `listDataSets` 刷新列表，支持按数据集「查看」「删除」，以及带二次确认的「清空全部」（`clearCollection`）。
4. **虚拟滚动查看** — 调用 `pagePointerData` 按 `seq` 升序分页读取已入库数据，滚动到底部前 500px 自动加载下一页。

关键常量：`ROW_HEIGHT = 60`、`VIEWPORT_ROWS = 20`、`PAGE_SIZE = 200`、`VSCROLL_HEIGHT = 600`。

---

## 五、云函数 `uniCloud-aliyun/cloudfunctions/`

每个云函数目录均包含 `index.js` 与 `package.json`（无第三方依赖）。

### 5.1 `parsePointerTxt` — 核心解析与入库

- 入参：`fileID`、`collectionName`（默认 `pointer_data`）、`moduleKey`（默认 `Sky-iOS-Gold`）、`dataSetName`、`dataSetId`、`mode`（`create` / `replace`）、`action`（`preview` / `save`）、`saveToDB`、`cacheFileID`。
- 流程：
  1. `downloadFromCloud()` 支持 `http(s)` 直链或 `cloud://` fileID（先换临时 URL），流式下载到 `/tmp`。
  2. `parsePointerFile()` 使用 `readline` **逐行**读取，跳过头部直到出现 `[数字]` 行；`parseOneLine()` 匹配 `Path:` 后的 `模块+基址 -> +偏移 -> ...` 结构，仅保留模块名等于 `moduleKey` 的行，并把十六进制转成安全整数。
  3. 生成条目：`key = moduleKey + 计数器`、`seq`（原始行序号）、`base`/`baseHex`、`offsets`/`offsetsHex`、`fullPath`、`rawLine`。
  4. **preview 模式**：将全量结果 JSON 上传到云存储 `cache/parse_*.json`，返回 `cacheFileID` 与 `matched`，不入库。
  5. **save 模式**：若带 `cacheFileID` 则直接读缓存，避免重复解析；`replace` 模式先按 `dataSetId` 删除旧数据；最后按 `BATCH_SIZE = 500` 批量 `add()` 入库，并清理临时文件与缓存文件。

### 5.2 `readCachePage`

下载 `cacheFileID` 对应的 JSON 数组，按 `page` / `pageSize`（默认 200）切片返回，供前端预览虚拟滚动使用。

### 5.3 `pagePointerData`

按 `dataSetId` 查询 `pointer_data`，`orderBy('seq', 'asc')`，`skip(page * pageSize).limit(pageSize)`，返回分页数据。

### 5.4 `listDataSets`

对 `pointer_data` 做聚合：`group by dataSetId`，统计 `count`、取 `name`（首条 `dataSetName`）、`createdAt`（最小 `parsedAt`），按时间倒序分页；过滤空 `_id` 并映射为前端所需字段。

### 5.5 `deleteDataSet`

按 `dataSetId` 删除 `pointer_data` 中的记录，同时尝试删除 `pointer_datasets` 元数据表中的记录。

### 5.6 `clearCollection`

循环分批删除（每轮最多 500 条，最多 500 轮），支持通过 `dataSetId` 只清空单个数据集；**必须传 `confirm: true`** 才会执行，防止误删。

### 5.7 `mergeChunks`

接收 `fileId`、`parts`、`partFileIDs`、`ext`，逐个从 `/tmp/part_i` 下载分片（支持 URL 或云 fileID），顺序合并后以 Buffer 上传到 `merged/<fileId>.<ext>`，返回新的 `fileID`。

---

## 六、数据库 `uniCloud-aliyun/database/`

- `pointer_data.schema.json`：指针数据集合 schema。当前 `permission` 的 read/create/update/delete 均为 `false`，即禁止客户端直接操作，所有读写都走云函数。
- `upload_record.schema.json`：上传记录集合 schema，同样是全关闭权限（预留）。
- `JQL查询.jql`：HBuilderX 中的 JQL 调试脚本示例（默认查询 `uni-id-users`），仅用于开发调试，不受 schema 权限控制。

> 注意：schema 中 properties 只声明了 `_id`，实际业务字段（`key`、`seq`、`base`、`offsets`、`dataSetId`、`parsedAt` 等）由云函数写入，属于 schemaless 字段。

---

## 七、`static/index.html` 独立演示页

这是一个**不依赖云端即可在浏览器直接打开**的 Demo，演示三件事：

1. 按 2MB 切片的前端分片上传流程（含进度条与失败模拟）；
2. 自定义正则规则（`ERROR|WARN`）的「云端解析」触发流程；
3. 解析结果表格展示。

其中真实 uniCloud 调用代码以注释形式保留在文件中，浏览器演示版用 `setTimeout` 和 `localStorage` 模拟云函数与数据库，便于前端验证交互。页面文案提到的 `parseTxtAndSave` 属于旧版演示命名，实际项目中的云函数名为 `parsePointerTxt`。

---

## 八、`unpackage/dist/` 构建产物

- `build/web/`：H5 平台的构建输出，`index.html` 引用带哈希的 `assets/*.js`、`assets/*.css`，以及 `static/logo.png`。
- `cache/.vite/deps/`：Vite 依赖预构建缓存元数据。

这些文件由 HBuilderX / Vite 生成，通常可在 `.gitignore` 中忽略；本次为「完整上传」一并保留在仓库中。

---

## 九、端到端数据流

```
选择 TXT ──上传──> 云存储 uploads/
      │
      ├─ callFunction parsePointerTxt(action=preview)
      │        └─ 逐行解析 ──> cache/parse_*.json ──> 返回 cacheFileID + matched
      │                              │
      │                              └─ readCachePage 分页 ──> 前端虚拟滚动预览
      │
      └─ 用户确认 ──> parsePointerTxt(action=save, cacheFileID)
               └─ 命中缓存 ──> 批量写入 pointer_data（每批 500 条）

浏览：listDataSets（数据集列表） ──> pagePointerData（按 seq 分页） ──> 虚拟滚动查看
维护：deleteDataSet（删单个数据集） / clearCollection（清空集合，需 confirm）
```

## 十、使用前提

- 需要在 HBuilderX 中关联一个 **uniCloud 阿里云服务空间**，并创建 `pointer_data`、`upload_record` 集合。
- 云函数需上传部署后，前端 `uniCloud.callFunction` 才能调用。
- `moduleKey` 默认 `Sky-iOS-Gold`，解析时只匹配该模块名；源文件中路径行格式需类似 `[序号] ... Path: Sky-iOS-Gold+基址 -> +偏移 -> +偏移`。
- 云端临时文件位于 `/tmp`，依赖云函数运行环境的临时存储；大文件预览依赖云存储缓存文件。
