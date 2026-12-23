const User = require("../models/user.js");
const Listing = require("../models/listing.js");
const Review = require("../models/review.js");
const mongoose = require("mongoose");
const { cloudinary } = require("../cloudinary.js");
const axios = require("axios");

const OTP_TTL_MS = 60 * 1000;
const OTP_RESEND_MS = 60 * 1000;

// Common email validation pattern
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getWaitSeconds(windowMs, lastSentAt) {
  return Math.max(1, Math.ceil((windowMs - (Date.now() - (lastSentAt || 0))) / 1000));
}
const ALLOWED_GENDERS = new Set(["Male", "Female", "Other", "Prefer not to say"]);

function parseSenderEmail(rawValue) {
  const value = String(rawValue || "").trim();
  const match = value.match(/<([^>]+)>/);
  if (match && match[1]) {
    return match[1].trim();
  }

  return value;
}

function generateOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function getResendCooldown(state) {
  return Math.max(0, Math.ceil((state.otpSentAt + OTP_RESEND_MS - Date.now()) / 1000));
}

function saveSession(session) {
  return new Promise((resolve, reject) => {
    session.save((err) => {
      if (err) {
        return reject(err);
      }
      resolve();
    });
  });
}

async function findUserByEmail(email) {
  return User.findOne({
    $or: [{ email }, { username: email }],
  });
}

async function sendOtpEmail(email, otp) {
  const apiKey = process.env.BREVO_API_KEY;
  const senderName = process.env.BREVO_SENDER_NAME || "WanderLust";
  const senderEmail = parseSenderEmail(process.env.BREVO_SENDER_EMAIL || process.env.FROM_EMAIL || process.env.EMAIL_USER);

  if (!apiKey || !senderEmail) {
    const missingConfig = [];
    if (!apiKey) missingConfig.push("BREVO_API_KEY");
    if (!senderEmail) missingConfig.push("BREVO_SENDER_EMAIL/FROM_EMAIL");
    throw new Error(`Brevo OTP config missing: ${missingConfig.join(", ")}.`);
  }

  await axios.post(
    "https://api.brevo.com/v3/smtp/email",
    {
      sender: {
        name: senderName,
        email: senderEmail,
      },
      to: [{ email }],
      subject: "WanderLust password reset code",
      htmlContent: `
        <div style="font-family:Arial,sans-serif;line-height:1.6;color:#111827">
          <h2 style="margin:0 0 12px">Reset your password</h2>
          <p style="margin:0 0 16px">Enter this OTP to reset your WanderLust password:</p>
          <div style="display:inline-block;padding:14px 18px;border:1px solid #e5e7eb;border-radius:12px;background:#f9fafb;font-size:30px;font-weight:700;letter-spacing:6px">${otp}</div>
          <p style="margin:16px 0 0">This code expires in 1 minute.</p>
        </div>
      `,
      textContent: `Your WanderLust OTP is ${otp}. It expires in 1 minute.`,
    },
    {
      headers: {
        accept: "application/json",
        "api-key": apiKey,
        "content-type": "application/json",
      },
    }
  ).catch((error) => {
    const responseMessage = error?.response?.data?.message || error?.response?.data?.error || error.message;
    throw new Error(`Brevo request failed: ${responseMessage}`);
  });
}

//GET SIGNUP
  module.exports.getSignUp=(req, res) => {
  res.render("../views/users/signup.ejs", { formData: {} });
};

function renderSignUpError(res, message, formData) {
  return res.status(400).render("../views/users/signup.ejs", {
    error: [message],
    formData,
  });
}

//POST SIGNUP
module.exports.postSignUp=async (req, res, next) => {
    try {
      const formData = {
        username: String(req.body.username || "").trim(),
        firstName: String(req.body.firstName || "").trim(),
        lastName: String(req.body.lastName || "").trim(),
        age: String(req.body.age || "").trim(),
        gender: String(req.body.gender || "").trim(),
        email: String(req.body.email || "").trim(),
      };
      const trimmedEmail = formData.email.toLowerCase();
      const parsedAge = Number.parseInt(formData.age, 10);
      const finalUsername = formData.username || trimmedEmail;
      const trimmedPassword = String(req.body.password || "").trim();

      if (!formData.firstName || !formData.lastName) {
        return renderSignUpError(res, "Please enter your first and last name.", formData);
      }

      if (!Number.isInteger(parsedAge) || parsedAge <= 0) {
        return renderSignUpError(res, "Please enter a valid age.", formData);
      }

      if (!ALLOWED_GENDERS.has(formData.gender)) {
        return renderSignUpError(res, "Please select a valid gender.", formData);
      }

      if (!EMAIL_PATTERN.test(trimmedEmail)) {
        return renderSignUpError(res, "Please enter a valid email address.", formData);
      }

      const strongPasswordPattern = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
      if (!strongPasswordPattern.test(trimmedPassword)) {
        return renderSignUpError(res, "Password must be at least 8 characters and include uppercase, lowercase, number, and special character.", formData);
      }

      const existingUsername = await User.findOne({ username: finalUsername });
      if (existingUsername) {
        return renderSignUpError(res, "That username is already taken.", formData);
      }

      const existingEmail = await User.findOne({ email: trimmedEmail });
      if (existingEmail) {
        return renderSignUpError(res, "An account already exists with that email address.", formData);
      }

      const newUser = new User({
        username: finalUsername,
        email: trimmedEmail,
        firstName: formData.firstName,
        lastName: formData.lastName,
        age: parsedAge,
        gender: formData.gender,
      });

      const registeredUser = await User.register(newUser, trimmedPassword);
      req.logIn(registeredUser, (err) => {
        if (err) {
          return next(err);
        }
        req.flash("success", "User registered successfully.");
        res.redirect("/listings");
      });
    } catch (err) {
      const formData = {
        username: String(req.body.username || "").trim(),
        firstName: String(req.body.firstName || "").trim(),
        lastName: String(req.body.lastName || "").trim(),
        age: String(req.body.age || "").trim(),
        gender: String(req.body.gender || "").trim(),
        email: String(req.body.email || "").trim(),
      };
      renderSignUpError(res, err.message, formData);
  }
};

module.exports.getForgotPasswordPage = (req, res) => {
  res.render("../views/users/forgot-password.ejs");
};

module.exports.postForgotPassword = async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    if (!EMAIL_PATTERN.test(email)) {
      req.flash("error", "Please enter a valid email address.");
      return res.redirect("/forgot-password");
    }

    const user = await findUserByEmail(email);
    if (!user) {
      req.flash("error", "No account found for that email address.");
      return res.redirect("/forgot-password");
    }

    const otp = generateOtp();
    req.session.pendingPasswordReset = {
      userId: String(user._id),
      email,
      otp,
      expiresAt: Date.now() + OTP_TTL_MS,
      otpSentAt: Date.now(),
    };

    await sendOtpEmail(email, otp);
    req.flash("success", "We sent a reset OTP to your email address.");
    res.redirect("/forgot-password/verify");
  } catch (err) {
    delete req.session.pendingPasswordReset;
    req.flash("error", err.message);
    res.redirect("/forgot-password");
  }
};

module.exports.getForgotPasswordVerifyPage = (req, res) => {
  const resetState = req.session.pendingPasswordReset;
  if (!resetState) {
    req.flash("error", "Please start password reset again.");
    return res.redirect("/forgot-password");
  }

  res.render("../views/users/forgot-password-verify.ejs", {
    email: resetState.email,
    resendCooldown: getResendCooldown(resetState),
  });
};

module.exports.postForgotPasswordVerify = async (req, res) => {
  try {
    const resetState = req.session.pendingPasswordReset;
    const enteredOtp = String(req.body.otp || "").trim();

    if (!resetState) {
      req.flash("error", "Password reset session expired. Please start again.");
      return res.redirect("/forgot-password");
    }

    if (Date.now() > resetState.expiresAt) {
      req.flash("error", "OTP expired. Please resend a new code.");
      return res.redirect("/forgot-password/verify");
    }

    if (enteredOtp !== resetState.otp) {
      req.flash("error", "Invalid OTP. Please try again.");
      return res.redirect("/forgot-password/verify");
    }

    req.session.verifiedPasswordReset = {
      userId: resetState.userId,
      email: resetState.email,
      verifiedAt: Date.now(),
    };
    delete req.session.pendingPasswordReset;
    await saveSession(req.session);
    res.redirect("/forgot-password/reset");
  } catch (err) {
    delete req.session.pendingPasswordReset;
    req.flash("error", err.message);
    res.redirect("/forgot-password");
  }
};

module.exports.getForgotPasswordResetPage = (req, res) => {
  const verifiedReset = req.session.verifiedPasswordReset;
  if (!verifiedReset) {
    req.flash("error", "Please verify the OTP first.");
    return res.redirect("/forgot-password");
  }

  res.render("../views/users/forgot-password-reset.ejs", { email: verifiedReset.email });
};

module.exports.postForgotPasswordReset = async (req, res, next) => {
  try {
    const verifiedReset = req.session.verifiedPasswordReset;
    const password = String(req.body.password || "").trim();

    if (!verifiedReset) {
      req.flash("error", "Please verify the OTP first.");
      return res.redirect("/forgot-password");
    }

    const strongPasswordPattern = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
    if (!strongPasswordPattern.test(password)) {
      req.flash("error", "Password must be at least 8 characters and include uppercase, lowercase, number, and special character.");
      return res.redirect("/forgot-password/reset");
    }

    const user = await User.findById(verifiedReset.userId);
    if (!user) {
      delete req.session.verifiedPasswordReset;
      req.flash("error", "Account not found. Please start password reset again.");
      return res.redirect("/forgot-password");
    }

    await user.setPassword(password);
    await user.save();
    delete req.session.verifiedPasswordReset;
    req.flash("success", "Password reset successfully. Please log in with your new password.");
    res.redirect("/login");
  } catch (err) {
    delete req.session.verifiedPasswordReset;
    req.flash("error", err.message);
    res.redirect("/forgot-password");
  }
};

module.exports.resendPasswordResetOtp = async (req, res) => {
  try {
    const resetState = req.session.pendingPasswordReset;
    if (!resetState) {
      req.flash("error", "Please start password reset again.");
      return res.redirect("/forgot-password");
    }

    if (Date.now() - resetState.otpSentAt < OTP_RESEND_MS) {
      const waitSeconds = getWaitSeconds(OTP_RESEND_MS, resetState.otpSentAt);
      req.flash("error", `Please wait ${waitSeconds}s before resending the OTP.`);
      return res.redirect("/forgot-password/verify");
    }

    const otp = generateOtp();
    resetState.otp = otp;
    resetState.expiresAt = Date.now() + OTP_TTL_MS;
    resetState.otpSentAt = Date.now();

    await sendOtpEmail(resetState.email, otp);
    await saveSession(req.session);
    req.flash("success", "A new reset OTP has been sent to your email address.");
    res.redirect("/forgot-password/verify");
  } catch (err) {
    req.flash("error", err.message);
    res.redirect("/forgot-password/verify");
  }
};


  //GET LOGIN
  module.exports.getLogIn=(req, res) => {
  res.render("../views/users/login.ejs");
};

  module.exports.getProfilePage = (req, res) => {
    if (!req.isAuthenticated()) {
      req.flash("error", "Please log in to view your profile.");
      return res.redirect("/login");
    }

    res.render("../views/users/profile.ejs", { user: req.user });
  };

function getCloudinaryPublicId(image) {
  const storedPublicId = image.filename || image.filname;
  if (storedPublicId) {
    return String(storedPublicId).replace(/\.[^/.]+$/, "");
  }

  if (!image.url) {
    return null;
  }

  const imageUrl = new URL(image.url);
  if (!imageUrl.hostname.endsWith(".cloudinary.com")) {
    throw new Error("A listing image is not stored on Cloudinary.");
  }

  const pathParts = imageUrl.pathname.split("/").filter(Boolean);
  const uploadIndex = pathParts.findIndex((part, index) => part === "upload" && pathParts[index - 1] === "image");
  if (uploadIndex === -1) {
    throw new Error("Could not identify a listing image on Cloudinary.");
  }

  let publicIdParts = pathParts.slice(uploadIndex + 1);
  if (/^v\d+$/.test(publicIdParts[0] || "")) {
    publicIdParts = publicIdParts.slice(1);
  }
  if (publicIdParts.length === 0) {
    throw new Error("Could not identify a listing image on Cloudinary.");
  }

  const lastPart = publicIdParts.length - 1;
  publicIdParts[lastPart] = publicIdParts[lastPart].replace(/\.[^.]+$/, "");
  return publicIdParts.join("/");
}

module.exports.deleteProfile = async (req, res, next) => {
  if (req.body.confirmDelete !== "yes") {
    req.flash("error", "Confirm the deletion checkbox before deleting your account.");
    return res.redirect("/profile");
  }

  const userId = req.user._id;
  try {
    const ownedListings = await Listing.find({ owner: userId }).select("image").lean();
    const publicIds = [...new Set(
      ownedListings
        .map((listing) => getCloudinaryPublicId(listing.image || {}))
        .filter(Boolean)
    )];
    const imageResults = await Promise.allSettled(
      publicIds.map((publicId) => cloudinary.uploader.destroy(publicId, {
        resource_type: "image",
        invalidate: true,
      }))
    );
    const failedImageResult = imageResults.find((result) =>
      result.status === "rejected" ||
      !["ok", "not found"].includes(result.value?.result)
    );

    if (failedImageResult) {
      const error = failedImageResult.status === "rejected"
        ? failedImageResult.reason
        : new Error("Cloudinary did not confirm deletion of a listing image.");
      const errorMessage = error instanceof Error ? error.message : String(error);
      req.flash("error", `Account deletion stopped because listing images could not be fully removed: ${errorMessage}`);
      return res.redirect("/profile");
    }
  } catch (err) {
    req.flash("error", `Account deletion stopped because listing images could not be removed: ${err.message}`);
    return res.redirect("/profile");
  }

  let session;
  try {
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      const ownedListings = await Listing.find({ owner: userId })
        .select("reviews")
        .session(session)
        .lean();
      const listingReviewIds = ownedListings.flatMap((listing) => listing.reviews || []);
      const authoredReviews = await Review.find({ author: userId })
        .select("_id")
        .session(session)
        .lean();
      const authoredReviewIds = authoredReviews.map((review) => review._id);

      if (authoredReviewIds.length > 0) {
        await Listing.updateMany(
          { reviews: { $in: authoredReviewIds } },
          { $pull: { reviews: { $in: authoredReviewIds } } },
          { session }
        );
      }

      await Review.deleteMany({
        $or: [
          { author: userId },
          { _id: { $in: listingReviewIds } },
        ],
      }, { session });
      await Listing.deleteMany({ owner: userId }, { session });

      const deletedUser = await User.findByIdAndDelete(userId, { session });
      if (!deletedUser) {
        throw new Error("The account could not be found.");
      }
    });
  } catch (err) {
    req.flash("error", `Account deletion failed after listing image cleanup; your account records were not committed. Please retry. Details: ${err.message}`);
    return res.redirect("/profile");
  } finally {
    if (session) {
      await session.endSession();
    }
  }

  req.flash("success", "Your account, listings, reviews, and listing images have been permanently deleted.");
  req.logOut((err) => {
    if (err) {
      return next(err);
    }
    res.redirect("/login");
  });
};

// POST LOGIN
module.exports.postLogIn=async(req, res) => {
    req.flash("success","Welcome to  WanderLust World:");
    let redirectUrl=res.locals.redirectUrl || "/listings";
    res.redirect(redirectUrl)
  };


// GET LOGIN
module.exports.getLogOut=(req,res,next)=>{
  req.logOut((err)=>{
    if(err){
      return next(err);
    }
    req.flash("success","You Got LogOut!");
    res.redirect("/listings");

  })
};

