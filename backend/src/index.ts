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
import { adminRouter } from './routes/admin.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { livekitRouter } from './routes/livekit.routes.js';
import { paymentRouter } from './routes/payment.routes.js';
import { rewardsRouter } from './routes/rewards.routes.js';
import { testsRouter } from './routes/tests.routes.js';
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

app.use('/api/admin', adminRouter);
app.use('/api/auth', authRouter);
app.use('/api/livekit', livekitRouter);
app.use('/api/videos', videoRouter);
app.use('/api/payments', paymentRouter);
app.use('/api/rewards', rewardsRouter);
app.use('/api/tests', testsRouter);

// Serve Desktop / Web PWA bundle from backend/web-app (if built)
const candidateWebDirs = [
  path.resolve(process.cwd(), 'web-app'),
  path.resolve(process.cwd(), 'backend/web-app'),
];
const webAppDir = candidateWebDirs.find((dir) =>
  fs.existsSync(path.join(dir, 'index.html')),
);

if (webAppDir) {
  app.use(
    express.static(webAppDir, {
      index: false,
      setHeaders: (res, filePath) => {
        const normalized = filePath.replace(/\\/g, '/');
        if (
          normalized.endsWith('/index.html') ||
          normalized.endsWith('/sw.js') ||
          normalized.endsWith('/manifest.webmanifest') ||
          normalized.endsWith('/app-version.json')
        ) {
          res.setHeader(
            'Cache-Control',
            'no-store, no-cache, must-revalidate',
          );
          return;
        }

        if (
          normalized.includes('/_expo/static/') ||
          normalized.includes('/assets/')
        ) {
          res.setHeader(
            'Cache-Control',
            'public, max-age=31536000, immutable',
          );
          return;
        }

        res.setHeader('Cache-Control', 'public, max-age=3600');
      },
    }),
  );

  app.get('*', (req: Request, res: Response, next: NextFunction) => {
    if (
      req.path.startsWith('/api/') ||
      req.path === '/health' ||
      req.path.startsWith('/_expo/') ||
      req.path.startsWith('/assets/') ||
      /\.[a-z0-9]+$/i.test(req.path)
    ) {
      next();
      return;
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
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
