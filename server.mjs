import app from "./app.mjs";
const port = Number(process.env.PORT || 3027);
app.listen(port, process.env.HOST || "127.0.0.1", () =>
  console.log("Junction 27 desk listening on port " + port),
);
