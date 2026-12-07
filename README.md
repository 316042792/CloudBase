# 高考早读复习网站

妈妈和妹妹共用家庭账号，项目发起人用独立账号做手机测试。网站使用 CloudBase 用户名密码登录，由 PostgreSQL 根据当前用户身份返回档案并限制数据访问。[需求规格](specs/gaokao-review/requirements.md) · [实施计划](specs/gaokao-review/tasks.md)

| 用途 | 登录账号 | 网站 |
| --- | --- | --- |
| 妈妈和妹妹日常使用 | `gaokao_family` | [家庭正式入口](https://gaokao-review-gaokao-jiayou-d6gnktcxp379ce3ca.webapps.tcloudbase.com/) |
| 项目发起人手机测试 | `gaokao_test` | [独立测试入口](https://gaokao-preview-gaokao-jiayou-d6gnktcxp379ce3ca.webapps.tcloudbase.com/) |

家庭正式入口可直接收藏。后续版本发布到同一服务后，继续使用这个网址登录即可。

**早读手记。** 登录后即可看到“手记”。今日有部分回录的纸单时，点“继续回录”可跳到全单第一条待录序号。同日有多份原单时，可用日期、项数和短单号核对。明早已有单可直接打开，需要新单时点“准备明早复习单”，核对日期后再生成。“录入新内容”可直接打开记忆项表单。[第一批实施与验收记录](specs/gaokao-review/feedback-plan.md)

**回看进步。** 在「早读手记」下方，「这次想起来了」会展示一项上次评为「忘记」、这次评为「困难」「良好」或「轻松」的内容。点「查看这项的历史」可核对历次自评。「一周早读邮戳」按实际早读日期盖章，点日期章可看当天的条目和评分。补记往期早读后，翻到对应一周就能找到。[第二批实施与验收记录](specs/gaokao-review/feedback-plan.md)

**晚上备单。** 在“记忆项”录入描述或每行一个英语词，打开“复习单”选择明天。新单包含截至明天到期的所有待复习项。点“导出逐页 PDF”，按 A4 原尺寸打印。使用单面打印机时，先打正面，再沿长边手动翻纸打对应背面。第一次可以先试两张纸，检查页序和朝向。[四页试打印样本](https://gaokao-review-gaokao-jiayou-d6gnktcxp379ce3ca.webapps.tcloudbase.com/print-check/index.html?v=3)

**早读后回录。** 从“历史复习单”打开对应原单，点“回录纸上评分”，选择实际早读日期，按纸面顺序核对描述并录入。同日有多份单时，可用导出文件名的短单号核对。纸上空白的项可以留空。另一台设备用家庭账号重新打开原单即可核对评分。

“早读回执”显示整张原单的已录项数。四档评分保存成功后均会显示勾选标记和下次复习日期。可以中途收起，也可以在另一台设备上打开原单接着录。全单录齐时显示日期章，更正评分或再次打开仍可查看原回执。


[![Powered by CloudBase](https://7463-tcb-advanced-a656fc-1257967285.tcb.qcloud.la/mcp/powered-by-cloudbase-badge.svg)](https://github.com/TencentCloudBase/CloudBase-AI-ToolKit)  

> 本项目基于 [**CloudBase AI ToolKit**](https://github.com/TencentCloudBase/CloudBase-AI-ToolKit) 开发，通过AI提示词和 MCP 协议+云开发，让开发更智能、更高效，支持AI生成全栈代码、一键部署至腾讯云开发（免服务器）、智能日志修复。

## 原始模板介绍

- 🚀 基于 Vite 构建，提供极速的开发体验
- ⚛️ 使用 React 19 和 React Router 6 构建现代化 UI
- 🎨 集成 Tailwind CSS 和 DaisyUI 组件库，快速构建漂亮的界面
- 🔄 使用 Framer Motion 实现流畅的动画效果
- 🎁 深度集成腾讯云开发 CloudBase，提供一站式后端云服务

## 项目架构

### 前端架构

- **框架**：React 19
- **构建工具**：Vite
- **入口**：`src/App.tsx` 根据 CloudBase 会话显示登录页或档案页
- **样式**：Tailwind CSS + DaisyUI
- **动画**：Framer Motion

### 云开发资源

本项目使用了以下腾讯云开发（CloudBase）资源：

- **身份认证**：用于用户登录和身份验证
- **云数据库**：可用于存储应用数据
- **云函数**：可用于实现业务逻辑
- **云存储**：可用于存储文件
- **静态网站托管**：用于部署前端应用

## 开始使用

### 前提条件

- 本项目使用 Node.js 22.20.0 验证构建和排程测试。
- 腾讯云开发账号 (可在[腾讯云开发官网](https://tcb.cloud.tencent.com/)注册)

### 安装依赖

```bash
npm install
```

### 配置云开发环境

1. 将 `.env.example` 复制为 `.env.local`，填写目标环境的 `VITE_ENV_ID` 和 Web 端公开密钥 `VITE_PUBLISHABLE_KEY`。
2. 对新环境，先按文件名的时间顺序将[数据库迁移](cloudbase/migrations/)应用到 PostgreSQL，再由管理端用身份认证系统中的真实 UID 建立两条档案绑定。向 `public.review_profiles(owner_id, kind)` 写入家庭 UID 与 `family`、测试 UID 与 `test` 的对应关系。正式入口与测试入口使用同一上海环境，数据按登录账号隔离。该环境已完成绑定。
3. 在该环境中启用用户名密码登录，并核对访问网站所用的安全域名。修改上述变量后，重新启动 Vite 或重新构建。账号密码仅在登录页面输入。

### 本地开发

```bash
npm run dev
```

### 构建生产版本

```bash
npm run build
```

## 部署指南

### 发布正式站和测试站

两个站点都是 CloudBase Web 应用，目标环境为 `gaokao-jiayou-d6gnktcxp379ce3ca`（上海）。首个正式版本为 `gaokao-review-001`，发布自提交 `367e475`。

1. 用目标环境的公开配置运行 `npm run build`，将 `dist` 中的静态文件复制到独立的上传目录。
2. 通过 CloudBase MCP 的 `manageApps(action="deployApp")` 发布静态产物。测试站使用服务名 `gaokao-preview` 和路径 `/gaokao-preview`。测试通过后，将同一构建发布到正式服务 `gaokao-review` 和路径 `/gaokao-review`。后续发布沿用对应的服务名和路径。
3. 用返回的构建编号查询 `queryApps(action="getAppVersion")`。发布成功后，用带版本查询参数的 HTTPS 地址复验登录、原单回录和逐页 PDF。

## 目录结构

```
├── public/               # 静态资源
├── src/
│   ├── components/       # 可复用组件
│   ├── pages/            # 页面组件
│   ├── utils/            # 工具函数和云开发初始化
│   ├── App.jsx           # 应用入口
│   ├── main.jsx          # 渲染入口
│   └── index.css         # 全局样式
├── index.html            # HTML 模板
├── tailwind.config.js    # Tailwind 配置
├── postcss.config.js     # PostCSS 配置
├── vite.config.js        # Vite 配置
└── package.json          # 项目依赖
```

## 开始开发

首页位于 `src/pages/HomePage.jsx`，是应用的默认入口页面。您可以根据项目需求自定义首页内容。


## 模板路由示例

以下是原始 React 模板扩展路由的示例。当前登录与档案入口共用同一页面。


### 路由结构示例

```jsx
<Router>
  <div className="flex flex-col min-h-screen">
    <main className="flex-grow">
      <Routes>
        <Route path="/" element={<HomePage />} />
        {/* 可以在这里添加新的路由 */}
        <Route path="*" element={<HomePage />} />
      </Routes>
    </main>
    <Footer />
  </div>
</Router>
```

### 如何添加新页面和路由

1. 在 `src/pages` 目录下创建新页面组件，例如 `ProductPage.jsx`：

```jsx
import React from 'react';

const ProductPage = () => {
  return (
    <div className="container mx-auto py-8">
      <h1 className="text-3xl font-bold mb-4">产品页面</h1>
      <p>这是产品页面的内容</p>
    </div>
  );
};

export default ProductPage;
```

2. 在 `App.jsx` 中导入新页面并添加路由：

```jsx
import ProductPage from './pages/ProductPage';

// 在 Routes 中添加新路由
<Routes>
  <Route path="/" element={<HomePage />} />
  <Route path="/products" element={<ProductPage />} />
  <Route path="*" element={<HomePage />} />
</Routes>
```

3. 使用 Link 组件在页面中添加导航链接：

```jsx
import { Link } from 'react-router-dom';

// 在页面中添加链接
<Link to="/products" className="btn btn-primary">前往产品页面</Link>
```

### 使用路由参数

对于需要动态参数的路由，可以使用参数路径：

```jsx
// 在 App.jsx 中定义带参数的路由
<Route path="/product/:id" element={<ProductDetailPage />} />

// 在 ProductDetailPage.jsx 中获取参数
import { useParams } from 'react-router-dom';

const ProductDetailPage = () => {
  const { id } = useParams();
  
  return (
    <div className="container mx-auto py-8">
      <h1 className="text-3xl font-bold mb-4">产品详情</h1>
      <p>产品ID: {id}</p>
    </div>
  );
};
```

### 路由导航

除了使用 `<Link>` 组件，还可以使用编程式导航：

```jsx
import { useNavigate } from 'react-router-dom';

const ComponentWithNavigation = () => {
  const navigate = useNavigate();
  
  const handleClick = () => {
    navigate('/products');
    // 或者带参数: navigate('/product/123');
    // 或者返回上一页: navigate(-1);
  };
  
  return (
    <button onClick={handleClick} className="btn btn-primary">
      前往产品页面
    </button>
  );
};
```



## 云开发功能说明

### 初始化云开发

当前网站在 `src/utils/cloudbase.ts` 初始化 SDK，使用 `auth.getSession()` 恢复登录会话，并调用 `app.rdb().rpc("current_review_profile")` 读取该用户的档案绑定。数据库函数只返回本人绑定的档案。

### 档案数据与权限

- `review_profiles` 保存账号与档案的绑定。普通用户只读自己的绑定。
- `review_items` 保存描述、当前排程和版本。普通用户可新增和编辑本人条目的描述。所有者由当前会话确定，首次应复习日默认为北京时间次日。
- 录入页通过 `save_review_items` 一次保存一组描述。回执丢失后在同一页面重试会沿用原编号，已保存的项只保留一份。
- `generate_review_sheet` 在一次事务中，把该档案截至目标日到期的全部记忆项写入 `review_sheets` 和 `review_sheet_items`。原题号按应复习日、记忆项 ID 升序确定。已有单号重试会返回同一份原单，目标日没有到期项时不留下空单。普通账号可以读取自己的原单，明细由数据库生成。[生成复习单的迁移](cloudbase/migrations/20261205084114_generate_review_sheet.sql)
- `review_events` 保存四档评分、用于排程的复习时刻和首次录入时间。新评分的复习时刻统一为所选日期的北京时间 07:30，首次录入时间取数据库写入时刻。更正旧评分时沿用原记录的精确时刻。同一项每个北京时间早读日期只计一次。`save_sheet_rating` 在一个事务内保存评分与排程。[评分回录迁移](cloudbase/migrations/20261205094259_record_sheet_ratings.sql) · [按日期回录迁移](cloudbase/migrations/20261207004822_date_only_review_ratings.sql)

### 早读排程

[排程函数](src/utils/reviewSchedule.ts)使用锁定的 `ts-fsrs@5.4.2`、FSRS-6 默认权重和 90% 目标保留率，关闭随机扰动。按实际复习时间回放每一项的评分历史，分别保留算法到期时刻和北京时间上纸日期。“忘记”和当天到期的短间隔都安排在实际复习的次日早读。运行 `npm run test:schedule` 可验证四档评分、北京时间跨日、补记与更正。

### 逐页打印

在原单中点“导出逐页 PDF”，选择页码后打开或下载。每个文件恰好一页竖向 A4（210 × 297 毫米）。文件名包含复习日期、页序、正背面和短单号。打印选“实际大小”（100%），奇数页为正面，偶数页为背面，沿长边手动翻纸。[四页试打印样本](https://gaokao-review-gaokao-jiayou-d6gnktcxp379ce3ca.webapps.tcloudbase.com/print-check/index.html?v=3)

新单和尚未定页的历史单采用紧凑版。正背左右各留 12 毫米。页眉左侧是“早读复习单”，右侧并排显示日期和全单项数。黑白表格按“序号、回忆内容、1 忘记、2 困难、3 良好、4 轻松”排列。单行条目高 10.5 毫米，每档有一个 5.1 毫米方框，页脚显示页码和正背面。

描述按嵌入字体的实际字宽填入 107.1 毫米的内容栏，保留录入时的手动换行。自动折行时兼顾中文标点和英文单词，超过整栏宽度的长词才拆开。描述跨页时仅在最后一段旁印一次评分框。样本第 11 项的首行排至“与时间轴所”，下一行从“围”开始。[查看样本第 1 页](https://gaokao-review-gaokao-jiayou-d6gnktcxp379ce3ca.webapps.tcloudbase.com/print-check/page-01.pdf?v=3)

首次导出会保存原单的版式和每项的起止页。已按初版或速勾版定页的历史单，重打时沿用各自的版式和分页，方便对照手里的纸单。浏览器使用固定字库，遇到缺字会提示对应条目和字符。[分页迁移](cloudbase/migrations/20261205085216_freeze_sheet_layout.sql) · [紧凑版迁移](cloudbase/migrations/20261207025351_use_compact_sheet_layout.sql) · [字体许可证](public/licenses/NotoSansSC-OFL.txt)

### 纸单评分回录

1. 按纸单日期打开对应原单，点“回录纸上评分”。同日有多份单时，可核对导出文件名的短单号和纸上的条目描述。复习日期默认为纸单日期，可选择北京时间的今天或过去的日期。当天任意时刻都能录，补记时选实际早读的那一天。
2. 按序号核对描述，点选“忘记、困难、良好、轻松”中的一档。每项单独保存，纸上空白的项可留到下次。保存后可查看复习日期、首次录入时间和下次复习日。回到“记忆项”可看到累计复习次数。
3. 改分时点该题的“更正评分”，再选正确的一档。系统保留原时间和后续评分，用完整历史重算这一项。如果手机和平板录入不同分数，两端可核对已保存的结果。遇到“本次保存待确认”，可点原题的“重试保存”。

运行 `npm run test:ratings` 可验证补记与更正、重复提交、并发冲突、档案权限和事务回滚。

## 贡献指南

欢迎贡献代码、报告问题或提出改进建议！

## 许可证

MIT
