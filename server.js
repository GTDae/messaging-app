// Starts the app. Run with: npm run dev
import "dotenv/config";
import { createApp } from "./app.js";
import { createPrisma } from "./lib/prisma.js";

const PORT = process.env.PORT || 3000;
createApp({ prisma: createPrisma() }).listen(PORT, (error) => {
  if (error) throw error;
  console.log(`Stoep listening on port ${PORT}`);
});
