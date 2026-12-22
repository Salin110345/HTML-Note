# 离线预览与编辑模块

程序直接使用 `Web/lib` 下的本地脚本。运行编辑器无需安装 Node.js，也不会联网请求语法模块。代码预览按窗口渲染。进入源码编辑后才创建 CodeMirror 实例，切换文件或退出编辑时释放。

## 重新打包

在此目录使用 Node.js 和 npm 运行以下命令。第一条从锁文件安装构建依赖，需要 npm 仓库访问权限或已缓存的包。

```powershell
npm ci --ignore-scripts --no-audit --no-fund
node build.cjs
```

`editor.mjs` 和 `markdown.mjs` 各自生成一个脚本。构建程序同时从实际打包的依赖中提取许可证，更新 `Web/lib/SOURCE-LICENSES.txt`。语言别名和按需加载逻辑在 `Web/lib/source-languages.js`。

## 测试

可使用安装了 Edge 及 Playwright 的环境运行 `node ../Checks/SourceDocuments.cjs`。若 Playwright 未在 Node 默认查找路径中，设置 `PLAYWRIGHT_MODULE` 指向其安装位置。测试使用合成文档，离线验证 Markdown 渲染、批注定位所需的文字偏移、各语法解析器、长文件预览、输入和撤销，并检查编辑器卸载。

