require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
const axios = require('axios');

const app = express();
app.use(cors());
app.use(express.static('public'));
app.use(express.json());

const MONGO = process.env.MONGO_URI || 'mongodb://localhost:27017/restaurant_chatbot';
mongoose.connect(MONGO, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(()=>console.log('Mongo Connected'))
  .catch(err=>console.error(err));

// ---------- MODELS ----------
const MenuItemSchema = new mongoose.Schema({
  number: Number,
  name: String,
  description: String,
  price: Number,
});
const MenuItem = mongoose.model('MenuItem', MenuItemSchema);

const OrderSchema = new mongoose.Schema({
  sessionId: String,
  items: [{ menuItemId: mongoose.Types.ObjectId, name: String, price: Number, quantity: Number}],
  total: Number,
  status: { type: String, enum: ['cart', 'placed','paid','cancelled'], default: 'cart' },
  scheduledAt: Date,
  createdAt: { type: Date, default: Date.now },
  paystackRef: String,
  paystackAuthorizationUrl: String,
});
const Order = mongoose.model('Order', OrderSchema);

const SessionSchema = new mongoose.Schema({
  sessionId: String,
  createdAt: { type: Date, default: Date.now },
  currentOrderId: { type: mongoose.Types.ObjectId, default: null },
  orderHistory: [{ type: mongoose.Types.ObjectId, ref: 'Order' }],
  // lastPrompt records what the bot last asked the user (e.g. 'menu') so we can validate next inputs
  lastPrompt: { type: String, default: null },
});
const Session = mongoose.model('Session', SessionSchema);

// ---------- BOOTSTRAP MENU ----------
async function bootstrapMenu(){
  const count = await MenuItem.countDocuments();
  if(count === 0){
    const items = [
      { number: 1, name: 'Margherita Pizza', description: 'Classic', price: 2000},
      { number: 2, name: 'Jollof Rice & Chicken', description: 'Spicy jollof', price: 1800 },
      { number: 3, name: 'Pounded Yam & Egusi', description: 'Served with stew', price: 2500 },
      { number: 4, name: 'Burger & Fries', description: 'Beef burger', price: 1500},
      { number: 5, name: 'Soft Drink', description: 'Coke (330ml)', price: 300 },
    ];
    await MenuItem.insertMany(items);
    console.log('seeded menu');
  }
}
bootstrapMenu();

// ---------- HELPERS ----------
async function getOrCreateSession(sessionId){
  if(!sessionId){
    sessionId = uuidv4();
    const session = await Session.create({ sessionId });
    return session;
  }
  let session = await Session.findOne({ sessionId });
  if(!session){
    session = await Session.create({ sessionId });
  }
  return session;
}

function botWelcomeText(){
  return `Welcome! Choose an option:
Select 1 to Place an order
Select 99 to checkout order
Select 98 to see order history
Select 97 to see current order
Select 0 to cancel order`;
}

// ---------- ROUTES ----------
app.post('/chat', async (req, res) => {
  const { sessionId: incomingSessionId, text } = req.body;
  const session = await getOrCreateSession(incomingSessionId);
  const sessionId = session.sessionId;

  if(!text || text.trim() === ''){
    return res.json({ sessionId, messages: [{ from: 'bot', text: botWelcomeText() }] });
  }

  const input = text.trim();

  if(input === '1'){
    const menu = await MenuItem.find().sort({ number: 1 });
    const lines = menu.map(m => `${m.number}. ${m.name} - ₦${m.price}${m.options?.length ? ' (options: ' + m.options.join('/') + ')' : ''}`);
    const msg = `Menu:\n${lines.join('\n')}\n\nSend the menu number to add to cart.`;
    // record that the bot just showed the menu so numeric replies are valid
    session.lastPrompt = 'menu';
    await session.save();
    return res.json({ sessionId, messages: [{ from: 'bot', text: msg }] });
  }

  if(input === '99'){ // checkout (place order + direct to Paystack)
    let order = null;
    if(session.currentOrderId){
      order = await Order.findById(session.currentOrderId);
    }
    if(!order || order.items.length === 0){
      return res.json({ sessionId, messages: [{ from: 'bot', text: 'No order to place.' }] });
    }

    order.status = 'placed';
    await order.save();
    session.orderHistory.push(order._id);
    session.currentOrderId = null;
    await session.save();

    // ---------- PAYSTACK payment initialization ----------
    const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET || 'PAYSTACK_SECRET_KEY';
    try {
      const resInit = await axios.post(
        'https://api.paystack.co/transaction/initialize',
        {
          email: 'customer@test.com',
          amount: Math.round(order.total) * 100, // convert to kobo
          metadata: { orderId: order._id.toString() },
          callback_url: process.env.PAYSTACK_CALLBACK || `http://localhost:3000/pay/callback`,
        },
        { headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` } }
      );

      const { authorization_url, reference } = resInit.data.data;
      order.paystackRef = reference;
      order.paystackAuthorizationUrl = authorization_url;
      await order.save();

      return res.json({
        sessionId,
        messages: [
          {
            from: 'bot',
            text: `Order placed.<br>
                  Order ID: ${order._id}.<br>
                  Send 1 to place a new order.<br><br>
                  💳 <a href="${order.paystackAuthorizationUrl}" target="_blank">Pay Now</a>`
          }
        ]
      });

    } catch (err) {
      console.error(err.response?.data || err.message);
      return res.json({
        sessionId,
        messages: [{ from: 'bot', text: 'Order placed, but payment initialization failed. Please try again later.' }],
      });
    }
  }

  if(input === '98'){
    const hist = await Order.find({ sessionId: sessionId, status: { $in: ['placed','paid','cancelled'] } }).sort({ createdAt: -1 });
    if(hist.length === 0) return res.json({ sessionId, messages: [{ from: 'bot', text: 'No past orders.' }] });
    const lines = hist.map(o => `ID:${o._id} - ₦${o.total} - ${o.status} - ${o.createdAt.toLocaleString()}`);
    return res.json({ sessionId, messages: [{ from: 'bot', text: 'Order history:\n' + lines.join('\n') }] });
  }

  if(input === '97'){
    let order = null;
    if(session.currentOrderId) order = await Order.findById(session.currentOrderId);
    if(!order) return res.json({ sessionId, messages: [{ from: 'bot', text: 'No current order. Send 1 to start.' }] });
    if(order.items.length === 0) return res.json({ sessionId, messages: [{ from: 'bot', text: 'Your cart is empty.' }] });
    const lines = order.items.map((it, i) => `${i+1}. ${it.name} x${it.quantity} - ₦${it.price}`);
    return res.json({ sessionId, messages: [{ from: 'bot', text: `Current order (cart):\n${lines.join('\n')}\nTotal: ₦${order.total}\nSend 99 to checkout or 0 to cancel.` }], order });
  }

  if(input === '0'){
    if(session.currentOrderId){
      const order = await Order.findById(session.currentOrderId);
      if(order){
        order.status = 'cancelled';
        await order.save();
        session.currentOrderId = null;
        await session.save();
        return res.json({ sessionId, messages: [{ from: 'bot', text: `Order cancelled.` }] });
      }
    }
    return res.json({ sessionId, messages: [{ from: 'bot', text: 'No order to cancel.' }] });
  }

  const num = parseInt(input, 10);
  if(!isNaN(num)){
    // If user hasn't been shown the menu and there's no active cart, reject numeric inputs as invalid options
    if(!session.currentOrderId && session.lastPrompt !== 'menu'){
      return res.json({ sessionId, messages: [{ from: 'bot', text: `Invalid option '${input}'.\n` + botWelcomeText() }] });
    }

    const menuItem = await MenuItem.findOne({ number: num });
    if(!menuItem){
      return res.json({ sessionId, messages: [{ from: 'bot', text: 'Invalid menu number. Send 1 to view menu.' }] });
    }

    let order;
    if(session.currentOrderId){
      order = await Order.findById(session.currentOrderId);
    } else {
      order = await Order.create({ sessionId, items: [], total: 0, status: 'cart' });
      session.currentOrderId = order._id;
      // once a cart is created, clear lastPrompt
      session.lastPrompt = null;
      await session.save();
    }

    const itemObj = { menuItemId: menuItem._id, name: menuItem.name, price: menuItem.price, quantity: 1, chosenOptions: [] };
    order.items.push(itemObj);
    order.total = order.items.reduce((s, it) => s + (it.price * (it.quantity||1)), 0);
    await order.save();

    // clear lastPrompt after a successful add
    session.lastPrompt = null;
    await session.save();

    return res.json({
      sessionId,
      messages: [
        { from: 'bot', text: `Added ${menuItem.name} to cart.\nCurrent total: ₦${order.total}.\nSend 99 to checkout, 1 to add more, or 97 to view current order.` },
      ],
      order,
    });
  }

  return res.json({ sessionId, messages: [{ from: 'bot', text: `I didn't understand '${input}'.\n` + botWelcomeText() }] });
});

// ---------- PAYSTACK callback ----------
const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET || 'PAYSTACK_SECRET_KEY';
app.get('/pay/callback', async (req, res) => {
  const reference = req.query.reference;
  if(!reference) return res.send('No reference provided');
  try{
    const resp = await axios.get(`https://api.paystack.co/transaction/verify/${reference}`, {
      headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` }
    });
    const data = resp.data.data;
    const meta = data.metadata || {};
    const orderId = meta.orderId;
    if(orderId){
      const order = await Order.findById(orderId);
      if(order){
        order.status = 'paid';
        await order.save();
        return res.send('Payment successful. You can close this window and return to the chatbot.');
      }
    }
    return res.send('Payment verified but order not found.');
  } catch(err){
    console.error(err.response?.data || err.message);
    return res.send('Payment verification failed.');
  }
});

// ---------- HEALTH CHECK ----------
app.get('/', (req, res) => res.send('Restaurant Chatbot API running'));

const PORT = process.env.PORT || 4000;
app.listen(PORT, ()=>console.log('listening on', PORT));