# 🍴 Restaurant Chatbot

A simple **restaurant ordering chatbot** built with **Node.js**, **Express**, **MongoDB**, and **Paystack** integration for payment handling.  
It allows users to place food orders, view order history, checkout, and make payments via a conversational chatbot interface.

---

## 🚀 Features

✅ Interactive chatbot with menu selection  
✅ Order tracking and checkout system  
✅ Paystack payment integration (test & live ready)  
✅ Simple HTML/CSS/JavaScript frontend  
✅ MongoDB database for order and session tracking  

---

## 🧰 Tech Stack

- **Backend:** Node.js, Express.js  
- **Frontend:** HTML, CSS, Vanilla JavaScript  
- **Database:** MongoDB (via Mongoose)  
- **Payment Gateway:** Paystack API  
- **Environment:** dotenv  

---

## ⚙️ Installation and Setup

### 1️⃣ Clone the Repository

```bash
git clone https://github.com/<your-username>/restaurant-chatbot.git
cd restaurant-chatbot
```

### 2️⃣ Install Dependencies
```bash
npm install
```

### 3️⃣ Configure Environment Variables
```bash
PORT=4000
MONGO_URI=<your_mongodb_connection_string>
PAYSTACK_SECRET=<your_paystack_secret_key>
PAYSTACK_CALLBACK=http://localhost:4000/pay/callback
```

### ▶️ Running the App Locally
```bash
npm run start
npm run dev
```

### ☁️ Deploy to Render
1. Push this repository to GitHub.
2. In Render, create a **Web Service** from this repo.
3. Render start command is read from `Procfile` (`web: node server.js`).
4. Add environment variables from `sample.env.example` in Render dashboard.
5. Set callback URL to your Render domain, for example:
   `https://your-app.onrender.com/pay/callback`

---

### 🧠 Author
**Abosede Oke**

---

### Built with ❤️ using Node.js and Paystack.
For inquiries or contributions, feel free to fork and submit a pull request.

---

### 🧾 License

This project is licensed under the MIT License — you’re free to use, modify, and distribute it.