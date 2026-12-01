/**
 * 入口：创建应用实例并启动。
 */
import { App } from './app.js';

const app = new App();
window.__MCWEB_APP__ = app;
app.boot();
