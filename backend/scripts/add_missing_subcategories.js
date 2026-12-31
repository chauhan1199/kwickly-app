/**
 * Adds starter services to categories that have none, so customers can book them.
 *
 *   node scripts/add_missing_subcategories.js           shows what would be added (changes nothing)
 *   node scripts/add_missing_subcategories.js --apply   writes it to the database in MONGO_URI
 *
 * Only categories that already exist and have zero subcategories are touched. Nothing is edited or
 * deleted. New services have no photo of their own, so the app shows the category photo; a specific
 * photo can be uploaded later from Admin > Categories.
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Category = require('../src/modules/category/category.model');

const SERVICES = {
    'Astrology & spiritual service': ['Kundli / Birth Chart Reading', 'Kundli Matching for Marriage', 'Horoscope Consultation', 'Numerology Consultation', 'Palm Reading', 'Tarot Card Reading', 'Vastu Consultation (Home / Office)', 'Griha Pravesh Puja', 'Satyanarayan Katha / Puja', 'Havan / Shanti Puja', 'Muhurat Consultation', 'Pandit Booking for Ceremony'],
    'Sports & outdoor service': ['Cricket Coaching', 'Football Coaching', 'Badminton Coaching', 'Swimming Coaching', 'Skating Coaching', 'Tennis Coaching', 'Martial Arts / Self-Defence Training', 'Running / Marathon Training', 'Sports Equipment on Rent', 'Trekking / Camping Guide', 'Turf / Ground Maintenance', 'Sports Event Organising'],
    'Architecture & Structural Service': ['House Plan / Floor Plan Design', '3D Elevation Design', 'Structural Design & Drawing', 'Building Approval Drawings', 'Site Survey & Measurement', 'Structural Safety Inspection', 'Cost Estimation / BOQ', 'Renovation Planning', 'Site Supervision', 'Soil Testing Coordination'],
    'Digital marketing & Business': ['Social Media Management', 'Search Engine Optimisation (SEO)', 'Google Ads Management', 'Facebook / Instagram Ads', 'Google Business Profile Setup', 'Content Writing', 'WhatsApp Business Setup', 'Email / SMS Marketing', 'Online Store Listing (Amazon / Flipkart)', 'Branding & Business Consulting'],
    'Driver & Transport Service': ['Driver for a Day', 'Monthly Personal Driver', 'Outstation Driver', 'Night Driver', 'Airport Pickup / Drop', 'Car with Driver on Rent', 'Wedding Car with Driver', 'Tempo / Mini Truck Booking', 'School Pick-up & Drop', 'Learn Driving (Car Trainer)'],
    'Graphic Design & Creative Studio': ['Logo Design', 'Visiting Card Design', 'Brochure / Flyer Design', 'Banner / Hoarding Design', 'Social Media Post Design', 'Packaging / Label Design', 'Wedding / Event Invitation Design', 'Presentation Design', 'Illustration / Digital Art', 'Video Editing & Motion Graphics'],
    'Hr & staffing service': ['Office Staff Hiring', 'Housekeeping Staff', 'Security Guard Staffing', 'Receptionist / Front Desk Staff', 'Delivery / Field Staff Hiring', 'Event Staff / Promoters', 'Temporary / Contract Staffing', 'Payroll Management', 'Employee Background Verification', 'Resume Writing & Interview Preparation'],
    'Insurance & Documents Service': ['Health Insurance Assistance', 'Car / Bike Insurance Renewal', 'Life Insurance Assistance', 'Insurance Claim Support', 'PAN Card Assistance', 'Aadhaar Update Assistance', 'Passport Application Assistance', 'Driving Licence Assistance', 'Rent Agreement / Notary', 'GST Registration & Filing', 'Income Tax Return Filing', 'Marriage / Birth Certificate Assistance'],
    'Interior Design Service': ['Full Home Interior Design', 'Living Room Design', 'Bedroom Design', 'Modular Kitchen Design', 'Kids Room Design', 'Office / Shop Interior Design', 'False Ceiling Design', 'Lighting Design', 'Space Planning / 2D Layout', '3D Interior Visualisation', 'Home Styling & Decor'],
    'It & software development': ['Business Website Development', 'E-commerce Website', 'Android / iOS App Development', 'Custom Software / ERP', 'Website Maintenance', 'Billing / POS Software Setup', 'Payment Gateway Integration', 'Domain, Hosting & Email Setup', 'UI / UX Design', 'Bug Fixing & Code Support'],
    'Photography & Creative Service': ['Wedding Photography', 'Pre-Wedding Shoot', 'Baby / Kids Photoshoot', 'Birthday & Family Event Photography', 'Product Photography', 'Portfolio / Model Shoot', 'Corporate Event Photography', 'Drone Photography', 'Cinematic Videography', 'Photo Editing & Album Design'],
    'Pool, Gym & specialized maintenance': ['Swimming Pool Cleaning', 'Pool Water Treatment', 'Pool Pump / Filter Repair', 'Pool Leakage Repair', 'Treadmill Repair & Service', 'Gym Equipment Repair', 'Gym Equipment Installation', 'Sauna / Steam Room Service', 'Jacuzzi Maintenance', 'Annual Maintenance Contract (Pool / Gym)'],
    'Solar & Renewable Energy': ['Rooftop Solar Installation', 'Solar Panel Cleaning', 'Solar Panel Repair & Service', 'Solar Inverter Repair', 'Solar Water Heater Install', 'Solar Water Heater Repair', 'Solar Battery Install / Replace', 'Solar Street / Garden Light', 'Solar Site Survey & Estimate', 'Net Metering Assistance'],
    'Tech Support & Setup': ['Computer / Laptop Setup', 'Slow Computer Fix', 'Software Installation', 'Printer / Scanner Setup', 'WiFi & Internet Troubleshooting', 'Email & Account Setup', 'Data Backup & Transfer', 'Mobile Phone Setup & Transfer', 'Smart TV Setup', 'Remote Technical Support'],
    'Waterproofing & construction repair': ['Terrace Waterproofing', 'Bathroom Waterproofing', 'Basement Waterproofing', 'Wall Seepage / Dampness Treatment', 'Water Tank Waterproofing', 'Crack Filling & Repair', 'Concrete / RCC Repair', 'Plaster Repair', 'Expansion Joint Treatment', 'Balcony Leakage Repair'],
};

const apply = process.argv.includes('--apply');
const key = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ');
const byKey = new Map(Object.entries(SERVICES).map(([name, list]) => [key(name), list]));

(async () => {
    if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set');
    await mongoose.connect(process.env.MONGO_URI);
    const empty = (await Category.find()).filter((c) => !c.subcategories.length);
    let total = 0;
    for (const category of empty) {
        const names = byKey.get(key(category.name));
        if (!names) {
            console.log(`-  ${category.name}: no list prepared, skipped`);
            continue;
        }
        total += names.length;
        console.log(`${apply ? 'added ' : 'would add '}${names.length} to ${category.name}`);
        if (apply) {
            // The size check repeats in the query, so services added meanwhile are never overwritten
            await Category.updateOne(
                { _id: category._id, 'subcategories.0': { $exists: false } },
                { $push: { subcategories: { $each: names.map((name) => ({ name })) } } }
            );
        }
    }
    console.log(`\n${apply ? 'Added' : 'Would add'} ${total} services in ${empty.length} empty categories.`);
    console.log(apply ? 'The category list is cached for up to 24 hours. Open <backend URL>/api/v1/categories?refresh=true once to show them now.' : 'Nothing was changed. Run again with --apply to write it.');
    await mongoose.disconnect();
})().catch((err) => {
    console.error('Failed:', err.message);
    process.exit(1);
});
