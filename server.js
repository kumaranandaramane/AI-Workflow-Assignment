require("dotenv").config({
    path: require("path").resolve(__dirname, "../.env")
});

const app = require("./app");
const connectDB = require("./config/db");

const port = Number(process.env.PORT || 4000);

connectDB()
    .then(() => {
        app.listen(port, () => {
            console.log(`AI Payment Monitor listening on ${port}`);
        });
    })
    .catch(err => {
        console.error("Startup failed:", err);
        process.exit(1);
    });