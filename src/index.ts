import express, { Request, Response, NextFunction } from 'express';
import { paymentsRouter } from './routes/payments';
import { paymentStore } from './store/paymentStore';
import { AppError } from './errors/AppError';

const app = express();
app.use(express.json());

// Tune the charge failure simulation rate here (0 = always succeed, 1 = always fail).
paymentStore.config.simulateFailureRate = 0.2;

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
});

export default app;
