const express = require('express');
const cors = require('cors');
const nodemailer = require('nodemailer');
const multer = require('multer');
const path = require('path');
const fs = require('fs').promises;
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/uploads', express.static('uploads'));

// Configure multer for file uploads (cake design images)
const storage = multer.diskStorage({
  destination: async (req, file, cb) => {
    const uploadDir = 'uploads/designs';
    try {
      await fs.mkdir(uploadDir, { recursive: true });
      cb(null, uploadDir);
    } catch (error) {
      cb(error);
    }
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, 'design-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB limit
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'));
    }
  }
});

// Email transporter configuration
const transporter = nodemailer.createTransporter({
  service: 'gmail', // or your preferred email service
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

// In-memory storage (replace with database in production)
let orders = [];
let reviews = [];
let inventory = {
  chocolate: 50,
  redVelvet: 30,
  vanilla: 40,
  custom: 100
};

// Utility functions
const generateOrderId = () => {
  return 'DBK' + Date.now().toString().slice(-6) + Math.floor(Math.random() * 1000);
};

const validateEmail = (email) => {
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return re.test(email);
};

const validatePhone = (phone) => {
  const re = /^\+?[\d\s\-\(\)]{10,}$/;
  return re.test(phone);
};

// Routes

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'Dream Bakery API is running' });
});

// Get menu items
app.get('/api/menu', (req, res) => {
  const menu = {
    cakes: [
      { id: 1, name: 'Chocolate Delight', price: 25.99, available: inventory.chocolate > 0 },
      { id: 2, name: 'Red Velvet Dream', price: 28.99, available: inventory.redVelvet > 0 },
      { id: 3, name: 'Vanilla Classic', price: 22.99, available: inventory.vanilla > 0 },
      { id: 4, name: 'Custom Design', price: 35.99, available: inventory.custom > 0 }
    ],
    toppings: [
      { id: 1, name: 'Chocolate', price: 3.99 },
      { id: 2, name: 'Fruit', price: 4.99 },
      { id: 3, name: 'Sprinkles', price: 2.99 },
      { id: 4, name: 'Brownie', price: 5.99 },
      { id: 5, name: 'Cookie Dough', price: 4.99 }
    ]
  };
  res.json(menu);
});

// Place an order
app.post('/api/orders', upload.single('designImage'), async (req, res) => {
  try {
    const { customerName, email, phone, orderType, message, toppings, quantity = 1 } = req.body;

    // Validation
    if (!customerName || !email || !phone || !orderType) {
      return res.status(400).json({ 
        error: 'Missing required fields: customerName, email, phone, orderType' 
      });
    }

    if (!validateEmail(email)) {
      return res.status(400).json({ error: 'Invalid email format' });
    }

    if (!validatePhone(phone)) {
      return res.status(400).json({ error: 'Invalid phone number format' });
    }

    // Check inventory
    const orderTypeKey = orderType.toLowerCase().replace(' ', '');
    if (inventory[orderTypeKey] !== undefined && inventory[orderTypeKey] < quantity) {
      return res.status(400).json({ error: 'Insufficient inventory for this cake type' });
    }

    // Calculate price
    let basePrice = 25.99;
    switch (orderType.toLowerCase()) {
      case 'chocolate': basePrice = 25.99; break;
      case 'red velvet': basePrice = 28.99; break;
      case 'vanilla': basePrice = 22.99; break;
      case 'custom': basePrice = 35.99; break;
    }

    let toppingsPrice = 0;
    if (toppings && Array.isArray(toppings)) {
      const toppingPrices = { chocolate: 3.99, fruit: 4.99, sprinkles: 2.99, brownie: 5.99, 'cookie dough': 4.99 };
      toppingsPrice = toppings.reduce((sum, topping) => sum + (toppingPrices[topping.toLowerCase()] || 0), 0);
    }

    const totalPrice = (basePrice + toppingsPrice) * quantity;

    const order = {
      id: generateOrderId(),
      customerName,
      email,
      phone,
      orderType,
      message: message || '',
      toppings: toppings || [],
      quantity: parseInt(quantity),
      totalPrice: totalPrice.toFixed(2),
      designImage: req.file ? `/uploads/designs/${req.file.filename}` : null,
      status: 'pending',
      createdAt: new Date().toISOString(),
      estimatedDelivery: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() // 24 hours from now
    };

    orders.push(order);

    // Update inventory
    if (inventory[orderTypeKey] !== undefined) {
      inventory[orderTypeKey] -= quantity;
    }

    // Send confirmation email
    try {
      const mailOptions = {
        from: process.env.EMAIL_USER,
        to: email,
        subject: `Order Confirmation - ${order.id}`,
        html: `
          <h2>Thank you for your order at Dream Bakery!</h2>
          <p><strong>Order ID:</strong> ${order.id}</p>
          <p><strong>Customer:</strong> ${customerName}</p>
          <p><strong>Cake Type:</strong> ${orderType}</p>
          <p><strong>Quantity:</strong> ${quantity}</p>
          <p><strong>Total Price:</strong> $${totalPrice.toFixed(2)}</p>
          <p><strong>Estimated Delivery:</strong> ${new Date(order.estimatedDelivery).toLocaleDateString()}</p>
          ${message ? `<p><strong>Special Instructions:</strong> ${message}</p>` : ''}
          <p>We'll contact you soon with updates on your order!</p>
          <p>Phone: +7002337736</p>
          <p>Email: dreambakery@mail.com</p>
        `
      };

      await transporter.sendMail(mailOptions);
    } catch (emailError) {
      console.error('Email sending failed:', emailError);
    }

    res.status(201).json({
      success: true,
      message: 'Order placed successfully!',
      orderId: order.id,
      estimatedDelivery: order.estimatedDelivery,
      totalPrice: order.totalPrice
    });

  } catch (error) {
    console.error('Order processing error:', error);
    res.status(500).json({ error: 'Failed to process order' });
  }
});

// Get order status
app.get('/api/orders/:orderId', (req, res) => {
  const { orderId } = req.params;
  const order = orders.find(o => o.id === orderId);
  
  if (!order) {
    return res.status(404).json({ error: 'Order not found' });
  }

  res.json(order);
});

// Update order status (admin endpoint)
app.put('/api/orders/:orderId/status', (req, res) => {
  const { orderId } = req.params;
  const { status } = req.body;
  
  const orderIndex = orders.findIndex(o => o.id === orderId);
  if (orderIndex === -1) {
    return res.status(404).json({ error: 'Order not found' });
  }

  const validStatuses = ['pending', 'confirmed', 'preparing', 'ready', 'delivered', 'cancelled'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }

  orders[orderIndex].status = status;
  orders[orderIndex].updatedAt = new Date().toISOString();

  res.json({ success: true, message: 'Order status updated', order: orders[orderIndex] });
});

// Get all orders (admin endpoint)
app.get('/api/admin/orders', (req, res) => {
  const { status, date } = req.query;
  let filteredOrders = orders;

  if (status) {
    filteredOrders = filteredOrders.filter(order => order.status === status);
  }

  if (date) {
    filteredOrders = filteredOrders.filter(order => 
      order.createdAt.startsWith(date)
    );
  }

  res.json({
    orders: filteredOrders,
    total: filteredOrders.length,
    summary: {
      pending: orders.filter(o => o.status === 'pending').length,
      confirmed: orders.filter(o => o.status === 'confirmed').length,
      preparing: orders.filter(o => o.status === 'preparing').length,
      ready: orders.filter(o => o.status === 'ready').length,
      delivered: orders.filter(o => o.status === 'delivered').length,
      cancelled: orders.filter(o => o.status === 'cancelled').length
    }
  });
});

// Submit review
app.post('/api/reviews', (req, res) => {
  try {
    const { name, rating, comment } = req.body;

    if (!name || !rating || !comment) {
      return res.status(400).json({ error: 'Name, rating, and comment are required' });
    }

    if (rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Rating must be between 1 and 5' });
    }

    const review = {
      id: Date.now(),
      name,
      rating: parseInt(rating),
      comment,
      createdAt: new Date().toISOString(),
      approved: false // Reviews need approval
    };

    reviews.push(review);

    res.status(201).json({
      success: true,
      message: 'Review submitted successfully! It will be visible after approval.',
      reviewId: review.id
    });
  } catch (error) {
    console.error('Review submission error:', error);
    res.status(500).json({ error: 'Failed to submit review' });
  }
});

// Get approved reviews
app.get('/api/reviews', (req, res) => {
  const approvedReviews = reviews.filter(review => review.approved);
  res.json(approvedReviews);
});

// Get inventory status
app.get('/api/inventory', (req, res) => {
  res.json(inventory);
});

// Update inventory (admin endpoint)
app.put('/api/admin/inventory', (req, res) => {
  try {
    const updates = req.body;
    
    Object.keys(updates).forEach(key => {
      if (inventory.hasOwnProperty(key)) {
        inventory[key] = Math.max(0, parseInt(updates[key]));
      }
    });

    res.json({ success: true, inventory });
  } catch (error) {
    console.error('Inventory update error:', error);
    res.status(500).json({ error: 'Failed to update inventory' });
  }
});

// Contact form submission
app.post('/api/contact', async (req, res) => {
  try {
    const { name, email, phone, message } = req.body;

    if (!name || !email || !message) {
      return res.status(400).json({ error: 'Name, email, and message are required' });
    }

    if (!validateEmail(email)) {
      return res.status(400).json({ error: 'Invalid email format' });
    }

    // Send notification email to bakery
    try {
      const mailOptions = {
        from: process.env.EMAIL_USER,
        to: process.env.EMAIL_USER, // Send to bakery email
        subject: 'New Contact Form Submission - Dream Bakery',
        html: `
          <h2>New Contact Form Submission</h2>
          <p><strong>Name:</strong> ${name}</p>
          <p><strong>Email:</strong> ${email}</p>
          <p><strong>Phone:</strong> ${phone || 'Not provided'}</p>
          <p><strong>Message:</strong></p>
          <p>${message}</p>
          <p><em>Received at: ${new Date().toLocaleString()}</em></p>
        `
      };

      await transporter.sendMail(mailOptions);
    } catch (emailError) {
      console.error('Contact email sending failed:', emailError);
    }

    res.json({ success: true, message: 'Contact form submitted successfully!' });
  } catch (error) {
    console.error('Contact form error:', error);
    res.status(500).json({ error: 'Failed to submit contact form' });
  }
});

// Error handling middleware
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File size too large. Maximum 5MB allowed.' });
    }
  }
  
  console.error('Unhandled error:', error);
  res.status(500).json({ error: 'Internal server error' });
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// Start server
app.listen(PORT, () => {
  console.log(`Dream Bakery API server running on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/api/health`);
});

module.exports = app;
