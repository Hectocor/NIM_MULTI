import { createApiApp } from './app.js';

const { app } = createApiApp({ realtime: 'http-polling' });

export default app;
