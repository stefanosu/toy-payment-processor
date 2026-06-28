import express, { Request, Response, NextFunction } from 'express';
import swaggerUi from 'swagger-ui-express';
import { paymentsRouter } from './routes/payments';
import { paymentStore } from './store/paymentStore';
import { AppError } from './errors/AppError';
import { healthHandler } from './handlers/health';
import openapiSpec from './openapi/openapi.json';

const app = express();
app.use(express.json());

// Tune via SIMULATE_FAILURE_RATE env (0 = always succeed, 1 = always fail). Default 0.2.
const failureRateEnv = process.env['SIMULATE_FAILURE_RATE'];
paymentStore.config.simulateFailureRate =
  failureRateEnv !== undefined ? parseFloat(failureRateEnv) : 0.2;

app.get('/', (_req, res) => {
  res.redirect('/api-docs');
});

app.get('/health', healthHandler);
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openapiSpec));
app.use('/payments', paymentsRouter);

// Global error handler — catches thrown AppErrors and unexpected exceptions.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error('Unexpected error:', err);
  res.status(500).json({ error: 'Internal server error.' });
});

const PORT = process.env['PORT'] ?? 3001;
app.listen(PORT, () => {
  console.log(`Payment processor running on http://localhost:${PORT}`);
  console.log(`API docs available at http://localhost:${PORT}/api-docs`);
  console.log(`simulateFailureRate: ${paymentStore.config.simulateFailureRate}`);
});

export default app;
