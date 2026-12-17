import { createApiApp } from '../lib/app.js';

const { app } = createApiApp({ realtime: 'http-polling' });

export default app;
