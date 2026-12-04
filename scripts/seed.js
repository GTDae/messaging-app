// npm run seed
// Adds three made up people and a short conversation, so there is someone
// to message. They all have the password "password-for-demo".
import "dotenv/config";
import bcrypt from "bcryptjs";
import { createPrisma } from "../lib/prisma.js";

const prisma = createPrisma();
const passwordHash = await bcrypt.hash("password-for-demo", 10);
const now = new Date();
const people = [
  { username: "naledi", displayName: "Naledi", bio: "Weekend hiker. Will trade rusks for trail tips.", color: "pink" },
  { username: "thabo", displayName: "Thabo", bio: "Braai master in training.", color: "orange" },
  { username: "sipho", displayName: "Sipho", bio: "", color: "blue" },
];
const saved = [];
for (const person of people) {
  saved.push(await prisma.user.upsert({ where: { username: person.username }, update: {}, create: { ...person, passwordHash, createdAt: now } }));
}
if ((await prisma.message.count()) === 0) {
  const [naledi, thabo] = saved;
  await prisma.message.createMany({
    data: [
      { senderId: naledi.id, recipientId: thabo.id, body: "Are we still on for Saturday?", createdAt: new Date(now - 120000), readAt: now },
      { senderId: thabo.id, recipientId: naledi.id, body: "Yes. I will bring the wood.", createdAt: new Date(now - 60000) },
    ],
  });
}
console.log(`${await prisma.user.count()} users and ${await prisma.message.count()} messages are in the database`);
await prisma.$disconnect();
