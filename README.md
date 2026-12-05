# 高考早读复习网站

妈妈和妹妹共用家庭账号，项目发起人用独立账号做手机测试。步骤 1 接入 CloudBase 用户名密码登录，登录后可查看当前账号及档案类型。[需求规格](specs/gaokao-review/requirements.md) · [实施计划](specs/gaokao-review/tasks.md)

手机测试使用上海环境 `gaokao-jiayou-d6gnktcxp379ce3ca` 的独立服务 `gaokao-preview`。用测试账号登录后可以刷新页面，再退出，核对是否回到登录页。[打开手机测试入口](https://gaokao-preview-gaokao-jiayou-d6gnktcxp379ce3ca.webapps.tcloudbase.com/?v=step1-001)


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

- 安装 Node.js (版本 14 或更高)
- 腾讯云开发账号 (可在[腾讯云开发官网](https://tcb.cloud.tencent.com/)注册)

### 安装依赖

```bash
npm install
```

### 配置云开发环境

1. 将 `.env.example` 复制为 `.env.local`，填写目标环境的 `VITE_ENV_ID` 和 Web 端公开密钥 `VITE_PUBLISHABLE_KEY`。
2. 将两个普通应用账号的 CloudBase UID 分别填入 `VITE_FAMILY_USER_ID` 和 `VITE_TEST_USER_ID`。网页根据登录会话的 UID 显示对应的家庭档案或测试档案入口。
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

### 部署到云开发静态网站托管

1. 构建项目：`npm run build`
2. 登录腾讯云开发控制台
3. 进入您的环境 -> 静态网站托管
4. 上传 `dist` 目录中的文件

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

当前网站在 `src/utils/cloudbase.ts` 初始化 SDK，使用 `auth.getSession()` 恢复登录会话，并根据非匿名用户的 UID 确定档案入口。

### 使用云数据库、云函数、云存储

下段是原始模板的其他服务示例。复习档案的数据表和行级权限将在实施计划的第 2 步接入 PostgreSQL。

```jsx
import { app, checkLogin } from '../utils/cloudbase';

// 数据库操作
await checkLogin();
const db = app.database();
const result = await db.collection('users').get(); // 查询数据
await db.collection('users').add({ name: 'test' }); // 添加数据
// 调用云函数
const funcResult = await app.callFunction({ name: 'getEnvInfo' });
// 文件上传
const uploadResult = await app.uploadFile({ cloudPath: 'test.jpg', filePath: file });
// 数据模型
const models = app.models;
```

### 重要说明

1. 环境、Web 公开密钥和获准的用户 UID 通过上文的 `.env.local` 设置。
2. 用户名密码由 CloudBase 身份认证验证，档案访问权限将在数据库中按用户 UID 执行。
3. 所有云开发功能都通过初始化的应用实例直接调用，无需二次封装。
4. `checkLogin` 方法会检查当前登录状态，如果已登录则返回当前登录状态。
5. 在使用数据库、云函数、云存储等功能前，请确保在云开发控制台中已创建相应的资源。

## 贡献指南

欢迎贡献代码、报告问题或提出改进建议！

## 许可证

MIT
