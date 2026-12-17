import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import type { AuthenticatedRequest } from './middleware/auth.js';
import { authRouter } from './routes/auth.routes.js';
import { livekitRouter } from './routes/livekit.routes.js';
import { paymentRouter } from './routes/payment.routes.js';
import { videoRouter } from './routes/video.routes.js';

const app = express();

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  }),
);
app.use(
  cors({
    origin: env.allowedOrigins.includes('*') ? true : env.allowedOrigins,
    credentials: true,
  }),
);
app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'));

// Preserve raw body buffer for Razorpay HMAC webhook signature verification
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as AuthenticatedRequest).rawBody = buf;
    },
  }),
);

app.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    service: 'edtech-backend',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRouter);
app.use('/api/livekit', livekitRouter);
app.use('/api/videos', videoRouter);
app.use('/api/payments', paymentRouter);

// Serve Desktop / Web PWA bundle from backend/web-app (if built)
const candidateWebDirs = [
  path.resolve(process.cwd(), 'web-app'),
  path.resolve(process.cwd(), 'backend/web-app'),
];
const webAppDir = candidateWebDirs.find((dir) =>
  fs.existsSync(path.join(dir, 'index.html')),
);

if (webAppDir) {
  app.use(express.static(webAppDir));
  app.get('*', (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/') || req.path === '/health') {
      next();
      return;
    }
    res.sendFile(path.join(webAppDir, 'index.html'));
  });
}

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[API Error]', err);
  res.status(500).json({
    error: env.nodeEnv === 'production' ? 'Internal server error' : err.message,
  });
});

app.listen(env.port, '0.0.0.0', () => {
  console.log(`EdTech API listening on http://0.0.0.0:${env.port}`);
});
