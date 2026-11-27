const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const routes = require("./routes");

const app = express();
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(morgan("combined"));
app.use("/api", routes);

app.use((err, req, res, next) => {
  console.error(err);
  const status = err.code === 11000 ? 409 : 400;
  res.status(status).json({ success: false, message: err.message || "Internal server error" });
});

module.exports = app;
