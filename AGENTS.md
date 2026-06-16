# Agent 指南

## 项目概述

VSCode 扩展插件，用于一键为代码插入行注释并支持回退。

## 构建与打包流程

每次修改代码后，必须执行以下步骤：

### 1. 更新版本号

修改 `package.json` 中的 `version` 字段，遵循 [语义化版本](https://semver.org/)：

- **patch** (0.2.1 → 0.2.2)：Bug 修复、小改动
- **minor** (0.2.1 → 0.3.0)：新功能、向后兼容
- **major** (0.2.1 → 1.0.0)：破坏性变更

### 2. 编译 TypeScript

```bash
npm run compile
```

### 3. 打包 .vsix

```bash
npm run package
```

生成 `comment-inserter-x.x.x.vsix` 文件。

### 一键完成（推荐）

```bash
npm run compile && npm run package
```

## 版本变更规则

| 变更类型   | 版本类型 | 示例          |
| ---------- | -------- | ------------- |
| 新增功能   | minor    | 0.2.1 → 0.3.0 |
| Bug 修复   | patch    | 0.2.1 → 0.2.2 |
| 重构/优化  | patch    | 0.2.1 → 0.2.2 |
| 破坏性变更 | major    | 0.2.1 → 1.0.0 |

## 注意事项

- 修改代码后**必须**同时更新版本号，否则打包产物版本不会变化
- 打包前确保 `npm run compile` 编译通过，无 TypeScript 错误
- 当前版本：`0.3.0`
