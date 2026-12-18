# Pingrove · 探林

[English](README.md) · [接口约定](docs/protocol.md) · [开发计划](docs/roadmap.md) · [参与贡献](CONTRIBUTING.md) · [安全说明](SECURITY.md) · [MIT](LICENSE)

Pingrove 是给家庭服务器和 NAS 用的轻量服务看板。选中一个服务，可以查看它的说明、部署位置、监听地址、最近一次心跳或探活结果，以及它直接调用的服务。

Go 单进程内置中文看板。首版在内存中维护当前状态，无需单独部署数据库、采集器或链路追踪系统。

![Pingrove 演示环境中的六项服务、直接调用关系和探活状态](docs/demo.png)

## 先看示例

使用 Go 1.23 或更高版本，在仓库根目录运行以下命令。

```sh
go run ./cmd/pingrove -demo
```

打开 [127.0.0.1:7464](http://127.0.0.1:7464/)，选中 **Photos** 查看上下游。演示数据包含心跳超时的索引服务、Docker 缓存、托管数据库和手动登记的 NAS。演示模式会关闭上报接口和外部探测。

## 接入自研服务

停止演示进程。给看板和上报程序注入同一个 `PINGROVE_TOKEN`。下面的示例使用 OpenSSL 临时生成令牌。

```sh
export PINGROVE_TOKEN="$(openssl rand -hex 32)"
go run ./cmd/pingrove
```

在业务进程中每 30 秒调用一次发送函数，每次传入当前完整的直接依赖列表。调用失败时由业务进程决定如何记录和重试。

| 语言 | 接入方式 |
| --- | --- |
| [Go](sdk/heartbeat.go) | 导入 `github.com/shadyBugs/pingrove/sdk`，调用 `pingrove.Heartbeat(ctx, "photos", "db", "cache")` |
| [Python](sdk/python/pingrove.py) | 复制单文件并导入函数，调用 `heartbeat("photos", ["db", "cache"])` |
| [TypeScript](sdk/typescript/pingrove.ts) | 在 Node.js 服务端导入单文件，调用 `await heartbeat("photos", ["db", "cache"])` |

第一次上报自动登记服务。部署脚本可以通过 `PINGROVE_PATH` 和 `PINGROVE_LISTEN` 注入部署路径和监听地址。超过 90 秒未收到心跳时，服务标记为离线，保留最后一次已知关系。每条边仅表达 A 调用 B，无需传入请求内容、调用次数或 Trace ID。

## 接入第三方服务

复制 [examples/services.json](examples/services.json) 为 `services.local.json`，修改后运行 `go run ./cmd/pingrove -config services.local.json`。

- **Docker Redis** 可以填宿主机上实际可连接的映射地址。`listen` 用于展示，`target` 用于探活。
- **阿里云 RDS 或云 Redis** 可以不填部署路径。探测端能访问实例时，配置 `tcp` 和可达的目标地址。TCP 连接成功只证明端口可连接。
- **NAS 或其他设备** 可以用 `http` 检查返回 2xx 的健康端点，或者选择 `manual` 保留档案并标记为未知。
- **低频依赖** 可以在本地配置的 `calls` 里长期声明。每次上报只替换该服务上一次上报的关系。

配置在进程启动时读取。重启后静态档案仍在，动态档案需要等下一次心跳。当前版本不自动扫描 Docker 或云账号。

看板只监听本机回环地址。读取无需登录，写入使用共享令牌。请先阅读[安全说明](SECURITY.md)，不要直接暴露到公网。
