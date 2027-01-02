const Customer = require('../modules/customer/customer.model');
const { haversineDistance, EARTH_RADIUS_KM } = require('./geo.helper');

// What every new worker gets; it is not a limit the worker picked
const DEFAULT_SERVICE_RADIUS_KM = 10;

/** The distance limit a worker picked, or null for one still on the default (the search radius decides then). */
const chosenRadiusKm = (worker) =>
    worker.serviceRadius && (worker.serviceRadiusSet || worker.serviceRadius !== DEFAULT_SERVICE_RADIUS_KM)
        ? worker.serviceRadius
        : null;

/**
 * Finds eligible workers for a given job and radius.
 * @param {Object} job - The job object containing location, category, etc.
 * @param {Number} radiusKm - The global search radius in km for this round
 * @param {Number} minBalance - The minimum wallet balance required from settings
 * @returns {Promise<Array<String>>} Array of eligible worker ObjectIds (as strings)
 */
const findEligibleWorkers = async (job, radiusKm, minBalance = 100) => {
    const now = new Date();
    const globalRadiusRadians = radiusKm / EARTH_RADIUS_KM;
    const targetCity = job.addressDetails?.city;

    const workerQuery = {
        role: 'WORKER',
        isVerified: true,
        'kyc.status': 'APPROVED',
        isOnline: true,
        $or: [
            { 'subscription.isTrial': true, 'subscription.trialEndDate': { $gt: now } },
            { 'subscription.expiryDate': { $gt: now } },
            { 'subscription.isTrial': true, createdAt: { $gt: new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000) } }
        ],
        'wallet.balance': { $gte: minBalance },
        activeLocation: {
            $geoWithin: {
                $centerSphere: [
                    job.location.coordinates,
                    globalRadiusRadians // outer bound: current broadcast radius
                ]
            }
        }
    };

    // Round 1 stays within the city; 50 and 75 km reach the neighbouring towns
    if (targetCity && (job.broadcast?.round || 1) < 2) {
        const escaped = targetCity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const cityMatch = { $regex: new RegExp('^' + escaped + '$', 'i') }; // Case-insensitive exact match
        // A worker's city can live on their profile or on their last reported location;
        // either one matching is enough (the geo radius above still bounds the search).
        workerQuery.$and = [{
            $or: [
                { city: cityMatch },
                { 'activeLocation.addressDetails.city': cityMatch }
            ]
        }];
    }

    // Fetch candidate workers within global max radius
    const candidateWorkers = await Customer.find(workerQuery)
        .select('_id services serviceRadius serviceRadiusSet activeLocation city')
        .populate('services.category', 'name')
        .lean();

    const targetJobCategory = (job.category || '').trim().toLowerCase();
    const [jobLng, jobLat] = job.location.coordinates;

    const eligibleWorkerIds = candidateWorkers.filter(worker => {
        // Criteria 7: Category match
        const hasMatchingCategory = (worker.services || []).some(svc => {
            if (!svc.isActive) return false;
            const catName = (svc.categoryName || svc.category?.name || '').toString().trim().toLowerCase();
            return catName === targetJobCategory;
        });

        if (!hasMatchingCategory) return false;

        // Criteria 8: Worker's OWN serviceRadius bounds
        const workerCoords = worker.activeLocation?.coordinates;
        if (!workerCoords || workerCoords.length !== 2) return false;

        const effectiveLimit = Math.min(chosenRadiusKm(worker) || radiusKm, radiusKm);
        const distanceKm = haversineDistance([jobLng, jobLat], workerCoords);

        return distanceKm <= effectiveLimit;
    }).map(w => w._id.toString());

    return eligibleWorkerIds;
};

module.exports = {
    findEligibleWorkers,
    chosenRadiusKm
};
