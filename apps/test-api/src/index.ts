import { createApp } from "./app.ts";

const PORT = 8080;

createApp().listen(PORT, () => {
  console.log(`Mock API Server is running on http://localhost:${PORT}`);
});
