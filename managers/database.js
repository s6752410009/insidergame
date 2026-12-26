/**
 * Database Connection Manager
 * เชื่อมต่อ MongoDB
 */

const mongoose = require('mongoose');

let isConnected = false;

async function connectDB() {
    if (isConnected) {
        return true;
    }

    const mongoUrl = process.env.MONGO_URL;
    
    if (!mongoUrl) {
        console.log('⚠️ MONGO_URL not found, using JSON file fallback');
        return false;
    }

    try {
        await mongoose.connect(mongoUrl, {
            serverSelectionTimeoutMS: 10000,
            // ฐานข้อมูลอยู่ไกล (ราว 0.9 MB/วินาที): บีบอัดแล้วโหลดตอนเปิดเร็วขึ้นราว 6 เท่า · MONGO_URL ระบุ compressors เองได้
            ...(/[?&]compressors=/.test(mongoUrl) ? {} : { compressors: ['zlib'], zlibCompressionLevel: 1 }),
            // ส่งคำสั่งไปแล้วเงียบเกินนี้ = สายตาย ตัดแล้วแจ้ง error ให้ลองใหม่ (ค่าเดิมคือรอตลอดไป)
            socketTimeoutMS: 60000
        });
        isConnected = true;
        console.log('✅ Connected to MongoDB');
        return true;
    } catch (error) {
        console.error('❌ MongoDB connection error:', error.message);
        return false;
    }
}

function isDBConnected() {
    return isConnected;
}

module.exports = {
    connectDB,
    isDBConnected,
    mongoose
};
