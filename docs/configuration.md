# 运行配置

本文档负责说明配置来源和运行时配置边界。

## 配置来源

当前运行配置分为三类：

- 启动配置：`apps/api/.env`
- 运行时配置：SQLite `app_settings`
- 资源库存：SQLite `mailbox_pool_entries`

## 当前原则

- `.env` 只负责启动期参数
- 数据库存储运行期配置和库存实体
- `config.json` 已移除，不再作为运行来源

## 控制台配置范围

当前控制台主要管理：

- 邮件与 Sub2API 集成设置
- 定时任务设置
- 资源库存

说明：

- `mailpool` 库存不再放进配置表单，统一去资源页维护
- `Sub2API` 不再暴露独立开关；`URL` 或 `Key` 任一为空时自动视为关闭
- `flowDelayMs` 仍然作为启动配置，只在 `.env` 中维护

## 数据结构约定

- 核心业务表使用 `snake_case`
- `Sub2API` 同步结果存入 `run_sync_records`
- `Run` 事件主存储使用 `run_events`
- `runs.logsJson` / `runs.resultJson` / `runs.browserJson` 保留摘要语义

## 页面入口

- `/settings`：集成与策略设置
- `/resources`：资源库存管理
