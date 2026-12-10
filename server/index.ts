import { createApp } from './app.js';

const PORT = Number(process.env.PORT) || 4000;

createApp()
  .then((app) => {
    app.listen(PORT, () => {
      console.log(`SmartRoute backend listening on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to start SmartRoute server:', err);
    process.exit(1);
  });
