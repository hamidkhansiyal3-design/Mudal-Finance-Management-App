const User = require('../models/User');
const Transaction = require('../models/Transaction');
const Budget = require('../models/Budget');
const Goal = require('../models/Goal');
const Recurring = require('../models/Recurring');
const { processAutomation } = require('../utils/automation');

// @desc    Get current logged in user
// @route   GET /api/users/profile
// @access  Private
exports.getProfile = async (req, res) => {
  try {
    processAutomation(req.user.id); // Run in background
    const user = await User.findById(req.user.id);

    res.status(200).json({
      success: true,
      data: user,
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Update user profile
// @route   PUT /api/users/profile
// @access  Private
exports.updateProfile = async (req, res) => {
  try {
    const allowed = ['name', 'currency', 'monthlySalary', 'salarySettings', 'occupation', 'phoneNumber', 'categories'];
    const fieldsToUpdate = {};
    allowed.forEach((key) => {
      if (req.body[key] !== undefined) fieldsToUpdate[key] = req.body[key];
    });

    const user = await User.findByIdAndUpdate(req.user.id, fieldsToUpdate, {
      new: true,
      runValidators: true,
    });

    res.status(200).json({
      success: true,
      data: user,
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Change password
// @route   PUT /api/users/change-password
// @access  Private
exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Please provide current and new password' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'New password must be at least 6 characters' });
    }

    const user = await User.findById(req.user.id).select('+password');
    if (!(await user.matchPassword(currentPassword))) {
      return res.status(401).json({ success: false, message: 'Current password is incorrect' });
    }

    user.password = newPassword; // hashed by the pre-save hook
    await user.save();
    res.status(200).json({ success: true, message: 'Password updated' });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Delete account and all of its data
// @route   DELETE /api/users/account
// @access  Private
exports.deleteAccount = async (req, res) => {
  try {
    const id = req.user.id;
    await Promise.all([
      Transaction.deleteMany({ user: id }),
      Budget.deleteMany({ user: id }),
      Goal.deleteMany({ user: id }),
      Recurring.deleteMany({ user: id }),
    ]);
    await User.findByIdAndDelete(id);
    res.status(200).json({ success: true, message: 'Account deleted' });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};
