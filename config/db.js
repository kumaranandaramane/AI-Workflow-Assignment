const mongoose = require("mongoose");

async function connectDB() {
    const mongoURI = process.env.MONGODB_URI;

    if (!mongoURI) {
        throw new Error(
            "MONGODB_URI is missing. Please configure it in the root .env file."
        );
    }

    mongoose.set("strictQuery", true);

    await mongoose.connect(mongoURI);

    console.log("MongoDB connected successfully");
}

module.exports = connectDB;