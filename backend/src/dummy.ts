import express from "express";

const app = express();
const port = Number(process.env.PORT) || 4000;

app.get("/", (_req, res) => {
  res.json({ ok: true, service: "dummy-api" });
});

app.get("/health", (_req, res) => {
  res.json({ ok: true, status: "healthy" });
});

app.listen(port, () => {
  console.log(`[dummy-api] listening on ${port}`);
});
