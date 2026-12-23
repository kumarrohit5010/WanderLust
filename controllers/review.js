const Listing=require("../models/listing.js");
const Review=require("../models/review.js");

// CREATE REVIEW
module.exports.createReview=async(req,res)=>{
    // let {id}=req.params;//for this app.use(express.urlencoded({extended:true}));
    const listing=await Listing.findById(req.params.id);
    let newReview = new Review(req.body.review);
    newReview.author=req.user._id;
    listing.reviews.push(newReview);
    await newReview.save();
    await listing.save();
    req.flash("success","New Review Created!");
    res.redirect(`/listings/${listing._id}`);
};

//DELETE REVIEW
module.exports.deleteReview=async(req,res)=>{
    const {id,reviewId}=req.params;
    const listing = await Listing.findOneAndUpdate(
        { _id: id, reviews: reviewId },
        { $pull: { reviews: reviewId } }
    );

    if (!listing) {
        req.flash("error", "This review was already removed or does not belong to this listing.");
        return res.redirect(`/listings/${id}`);
    }

    const deletedReview = await Review.findOneAndDelete({
        _id: reviewId,
        author: req.user._id,
    });

    if (!deletedReview) {
        req.flash("error", "This review was already removed.");
        return res.redirect(`/listings/${id}`);
    }

    req.flash("success","Review Deleted!");
    res.redirect(`/listings/${id}`);
};