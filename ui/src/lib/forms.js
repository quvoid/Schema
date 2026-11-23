// Generator form definitions and JSON-LD builders (one entry per schema type).

const S = 'https://schema.org/';
const enumUrl = (v) => (v ? (/^https?:/.test(v) ? v : S + v) : undefined);
const num = (v) => (v === '' || v == null ? undefined : (isNaN(Number(v)) ? v : Number(v)));
const lines = (v) => String(v || '').split('\n').map((s) => s.trim()).filter(Boolean);
const csv = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
const one = (arr) => (arr.length === 0 ? undefined : arr.length === 1 ? arr[0] : arr);
const isoMin = (m) => (m ? `PT${Math.floor(m / 60) ? Math.floor(m / 60) + 'H' : ''}${m % 60 ? (m % 60) + 'M' : ''}` || 'PT0M' : undefined);
const address = (v) => (v.street || v.city || v.zip || v.country || v.region ? {
  '@type': 'PostalAddress', streetAddress: v.street, addressLocality: v.city, addressRegion: v.region, postalCode: v.zip, addressCountry: v.country,
} : undefined);

export function clean(o) {
  if (Array.isArray(o)) { const a = o.map(clean).filter((x) => x !== undefined); return a.length ? a : undefined; }
  if (o && typeof o === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(o)) { const c = clean(v); if (c !== undefined) out[k] = c; }
    const keys = Object.keys(out);
    if (!keys.length || (keys.length === 1 && keys[0] === '@type')) return undefined;
    return out;
  }
  if (o === '' || o == null || (typeof o === 'number' && isNaN(o))) return undefined;
  return typeof o === 'string' ? o.trim() : o;
}

const DAYS = { mo: 'Monday', tu: 'Tuesday', we: 'Wednesday', th: 'Thursday', fr: 'Friday', sa: 'Saturday', su: 'Sunday' };
function hoursSpec(text) {
  const out = [];
  for (const line of lines(text)) {
    const m = /^([a-z,\s-]+)\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/i.exec(line);
    if (!m) continue;
    const order = Object.keys(DAYS);
    const days = [];
    for (const part of m[1].toLowerCase().split(',').map((s) => s.trim()).filter(Boolean)) {
      const [a, b] = part.split('-').map((s) => s.trim().slice(0, 2));
      if (b && order.includes(a) && order.includes(b)) for (let i = order.indexOf(a); i <= order.indexOf(b); i++) days.push(DAYS[order[i]]);
      else if (DAYS[a]) days.push(DAYS[a]);
    }
    if (days.length) out.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: one(days), opens: m[2].padStart(5, '0'), closes: m[3].padStart(5, '0') });
  }
  return out.length ? out : undefined;
}

// ------------------------------------------------------------ type definitions
const ORG_TYPES = ['Organization', 'Corporation', 'NGO', 'EducationalOrganization', 'CollegeOrUniversity', 'School', 'GovernmentOrganization', 'MedicalOrganization', 'NewsMediaOrganization', 'OnlineBusiness', 'OnlineStore', 'SportsOrganization', 'LocalBusiness'];
const LB_TYPES = ['LocalBusiness', 'Store', 'Restaurant', 'CafeOrCoffeeShop', 'BarOrPub', 'Bakery', 'ProfessionalService', 'LegalService', 'Attorney', 'Dentist', 'Physician', 'MedicalClinic', 'HealthAndBeautyBusiness', 'BeautySalon', 'HairSalon', 'DaySpa', 'AutoRepair', 'AutoDealer', 'HomeAndConstructionBusiness', 'Plumber', 'Electrician', 'HVACBusiness', 'RoofingContractor', 'GeneralContractor', 'Locksmith', 'MovingCompany', 'RealEstateAgent', 'FinancialService', 'AccountingService', 'InsuranceAgency', 'Hotel', 'LodgingBusiness', 'ExerciseGym', 'TravelAgency', 'ChildCare', 'ClothingStore', 'ElectronicsStore', 'FurnitureStore', 'GroceryStore', 'Pharmacy', 'VeterinaryCare'];
const AVAIL = ['', 'InStock', 'OutOfStock', 'PreOrder', 'BackOrder', 'LimitedAvailability', 'OnlineOnly', 'InStoreOnly', 'SoldOut', 'Discontinued'];
const CURR = ['', 'USD', 'EUR', 'GBP', 'INR', 'AUD', 'CAD', 'JPY', 'CNY', 'CHF', 'SEK', 'NZD', 'SGD', 'HKD', 'AED', 'BRL', 'MXN', 'ZAR'];
const ADDRESS = [
  { k: 'street', label: 'Street', full: true }, { k: 'city', label: 'City' }, { k: 'region', label: 'State / province / region' },
  { k: 'zip', label: 'Zip / postal code' }, { k: 'country', label: 'Country (ISO code, e.g. US)' },
];

export const TYPES = {
  article: {
    label: 'Article (NewsArticle, BlogPosting)',
    fields: [
      { k: 'articleType', label: 'Article @type', type: 'select', opts: ['Article', 'NewsArticle', 'BlogPosting'] },
      { k: 'url', label: 'URL' }, { k: 'headline', label: 'Headline', full: true, max: 110 },
      { k: 'images', label: 'Image URLs', type: 'list', full: true },
      { k: 'description', label: 'Short description of the article', type: 'textarea', full: true },
      { k: 'authorType', label: 'Author @type', type: 'select', opts: ['Person', 'Organization'], w: 'third' },
      { k: 'authorName', label: 'Author', w: 'third' }, { k: 'authorUrl', label: 'Author URL', w: 'third' },
      { k: 'publisherName', label: 'Publisher' }, { k: 'publisherLogo', label: 'Publisher logo URL' },
      { k: 'datePublished', label: 'Date published', type: 'date' }, { k: 'dateModified', label: 'Date modified', type: 'date' },
    ],
    build: (v) => ({
      '@type': v.articleType, mainEntityOfPage: v.url ? { '@type': 'WebPage', '@id': v.url } : undefined, headline: v.headline,
      description: v.description, image: one(v.images || []),
      author: { '@type': v.authorType, name: v.authorName, url: v.authorUrl },
      publisher: { '@type': 'Organization', name: v.publisherName, logo: v.publisherLogo ? { '@type': 'ImageObject', url: v.publisherLogo } : undefined },
      datePublished: v.datePublished, dateModified: v.dateModified,
    }),
  },
  breadcrumb: {
    label: 'Breadcrumb',
    fields: [{ k: 'crumbs', label: 'Page', type: 'repeat', add: 'Add page', sub: [{ k: 'name', label: "Page's name" }, { k: 'url', label: 'URL' }] }],
    build: (v) => ({
      '@type': 'BreadcrumbList',
      itemListElement: (v.crumbs || []).filter((c) => c.name || c.url).map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.url })),
    }),
  },
  event: {
    label: 'Event',
    fields: [
      { k: 'name', label: 'Name', full: true }, { k: 'image', label: 'Image URL', full: true },
      { k: 'description', label: "Event's description", type: 'textarea', full: true },
      { k: 'startDate', label: 'Start (e.g. 2025-06-01T19:00:00+01:00)' }, { k: 'endDate', label: 'End' },
      { k: 'eventStatus', label: 'Event status', type: 'select', opts: ['EventScheduled', 'EventCancelled', 'EventPostponed', 'EventRescheduled', 'EventMovedOnline'] },
      { k: 'attendanceMode', label: 'Attendance mode', type: 'select', opts: ['OfflineEventAttendanceMode', 'OnlineEventAttendanceMode', 'MixedEventAttendanceMode'] },
      { k: 'streamUrl', label: 'Stream URL (online events)', full: true },
      { group: 'Venue', fields: [{ k: 'venueName', label: "Venue's name", full: true }, ...ADDRESS] },
      { group: 'Performer & organizer', fields: [
        { k: 'performerType', label: 'Performer @type', type: 'select', opts: ['Person', 'PerformingGroup', 'MusicGroup', 'DanceGroup', 'TheaterGroup'] },
        { k: 'performerName', label: "Performer's name" }, { k: 'organizerName', label: 'Organizer' }, { k: 'organizerUrl', label: 'Organizer URL' }] },
      { group: 'Tickets', fields: [
        { k: 'offerUrl', label: 'Ticket URL', full: true }, { k: 'price', label: 'Price' }, { k: 'currency', label: 'Currency', type: 'select', opts: CURR },
        { k: 'availability', label: 'Availability', type: 'select', opts: AVAIL }, { k: 'validFrom', label: 'On sale from', type: 'date' }] },
    ],
    build: (v) => {
      const online = /Online|Mixed/.test(v.attendanceMode);
      const offline = !/^Online/.test(v.attendanceMode);
      const locs = [];
      if (online && v.streamUrl) locs.push({ '@type': 'VirtualLocation', url: v.streamUrl });
      if (offline) locs.push({ '@type': 'Place', name: v.venueName, address: address(v) });
      return {
        '@type': 'Event', name: v.name, description: v.description, image: v.image, startDate: v.startDate, endDate: v.endDate,
        eventStatus: enumUrl(v.eventStatus), eventAttendanceMode: enumUrl(v.attendanceMode), location: one(locs),
        performer: { '@type': v.performerType, name: v.performerName }, organizer: { '@type': 'Organization', name: v.organizerName, url: v.organizerUrl },
        offers: { '@type': 'Offer', url: v.offerUrl, price: num(v.price), priceCurrency: v.currency, availability: enumUrl(v.availability), validFrom: v.validFrom },
      };
    },
  },
  faq: {
    label: 'FAQ Page',
    fields: [{ k: 'faq', label: 'Question', type: 'repeat', add: 'Add question', sub: [{ k: 'q', label: 'Question' }, { k: 'a', label: 'Answer', type: 'textarea' }] }],
    build: (v) => ({
      '@type': 'FAQPage',
      mainEntity: (v.faq || []).filter((x) => x.q).map((x) => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })),
    }),
  },
  howto: {
    label: 'How-to',
    fields: [
      { k: 'name', label: 'Name', full: true }, { k: 'description', label: 'Description', type: 'textarea', full: true },
      { k: 'totalTime', label: 'Total time (minutes)' }, { k: 'image', label: 'Image URL' },
      { k: 'estimatedCost', label: 'Estimated cost' }, { k: 'currency', label: 'Currency', type: 'select', opts: CURR },
      { k: 'steps', label: 'Step', type: 'repeat', add: 'Add step', sub: [{ k: 'name', label: 'Step name (optional)' }, { k: 'text', label: 'Instructions', type: 'textarea' }, { k: 'image', label: 'Image URL' }, { k: 'url', label: 'URL' }] },
    ],
    build: (v) => ({
      '@type': 'HowTo', name: v.name, description: v.description, image: v.image, totalTime: isoMin(Number(v.totalTime) || 0),
      estimatedCost: v.estimatedCost ? { '@type': 'MonetaryAmount', currency: v.currency, value: num(v.estimatedCost) } : undefined,
      step: (v.steps || []).filter((s) => s.text).map((s) => ({ '@type': 'HowToStep', name: s.name, text: s.text, image: s.image, url: s.url })),
    }),
  },
  job: {
    label: 'Job Posting',
    fields: [
      { k: 'title', label: "Job's title", full: true }, { k: 'identifier', label: 'Identifier' },
      { k: 'employmentType', label: 'Employment type (FULL_TIME, PART_TIME, CONTRACTOR…)' },
      { k: 'description', label: "Job's description (HTML allowed)", type: 'textarea', full: true },
      { k: 'datePosted', label: 'Date posted', type: 'date' }, { k: 'validThrough', label: 'Valid through', type: 'date' },
      { group: 'Hiring organization', fields: [{ k: 'company', label: 'Company' }, { k: 'companyUrl', label: 'Company URL' }, { k: 'companyLogo', label: 'Company logo' }, { k: 'industry', label: 'Industry' }] },
      { group: 'Location', fields: [{ k: 'remote', label: 'Remote job?', type: 'select', opts: ['', 'yes'] }, ...ADDRESS] },
      { group: 'Salary', fields: [{ k: 'salaryMin', label: 'Salary (or min salary)' }, { k: 'salaryMax', label: 'Max salary' },
        { k: 'currency', label: 'Currency', type: 'select', opts: CURR }, { k: 'unit', label: 'Per', type: 'select', opts: ['', 'HOUR', 'DAY', 'WEEK', 'MONTH', 'YEAR'] }] },
      { k: 'responsibilities', label: 'Responsibilities', type: 'textarea', full: true }, { k: 'skills', label: 'Skills', type: 'textarea', full: true },
      { k: 'qualifications', label: 'Qualifications', type: 'textarea', full: true },
    ],
    build: (v) => ({
      '@type': 'JobPosting', title: v.title, description: v.description, identifier: v.identifier ? { '@type': 'PropertyValue', name: v.company, value: v.identifier } : undefined,
      datePosted: v.datePosted, validThrough: v.validThrough, employmentType: one(csv(v.employmentType)),
      hiringOrganization: { '@type': 'Organization', name: v.company, sameAs: v.companyUrl, logo: v.companyLogo }, industry: v.industry,
      jobLocationType: v.remote ? 'TELECOMMUTE' : undefined,
      applicantLocationRequirements: v.remote && v.country ? { '@type': 'Country', name: v.country } : undefined,
      jobLocation: address(v) ? { '@type': 'Place', address: address(v) } : undefined,
      baseSalary: v.salaryMin ? { '@type': 'MonetaryAmount', currency: v.currency, value: { '@type': 'QuantitativeValue', ...(v.salaryMax ? { minValue: num(v.salaryMin), maxValue: num(v.salaryMax) } : { value: num(v.salaryMin) }), unitText: v.unit } } : undefined,
      responsibilities: v.responsibilities, skills: v.skills, qualifications: v.qualifications,
    }),
  },
  localbusiness: {
    label: 'Local Business',
    fields: [
      { k: 'businessType', label: 'Business @type', type: 'select', opts: LB_TYPES }, { k: 'name', label: 'Name' },
      { k: 'image', label: 'Image URL' }, { k: 'id', label: '@id (URL)' }, { k: 'url', label: 'URL' }, { k: 'telephone', label: 'Phone' },
      { k: 'priceRange', label: 'Price range (e.g. $$)' }, { k: 'menu', label: 'Menu URL' }, { k: 'cuisine', label: 'Cuisine (comma separated)', full: true },
      { group: 'Address', fields: [...ADDRESS, { k: 'lat', label: 'Latitude' }, { k: 'lng', label: 'Longitude' }] },
      { k: 'hours', label: 'Opening hours, one per line (e.g. Mo-Fr 09:00-17:00)', type: 'textarea', full: true },
      { k: 'sameAs', label: 'Social profiles', type: 'list', full: true },
    ],
    build: (v) => ({
      '@type': v.businessType, '@id': v.id, name: v.name, image: v.image, url: v.url, telephone: v.telephone, priceRange: v.priceRange,
      hasMenu: v.menu, servesCuisine: one(csv(v.cuisine)), address: address(v),
      geo: v.lat && v.lng ? { '@type': 'GeoCoordinates', latitude: num(v.lat), longitude: num(v.lng) } : undefined,
      openingHoursSpecification: hoursSpec(v.hours), sameAs: one(v.sameAs || []),
    }),
  },
  organization: {
    label: 'Organization (Logo, Contacts, Social Profile)',
    fields: [
      { k: 'orgType', label: 'Organization @type', type: 'select', opts: ORG_TYPES }, { k: 'name', label: 'Name' },
      { k: 'alternateName', label: 'Alternate name' }, { k: 'url', label: 'URL' }, { k: 'logo', label: 'Logo URL', full: true },
      { k: 'description', label: 'Description', type: 'textarea', full: true },
      { group: 'Contact', fields: [{ k: 'telephone', label: 'Phone' }, { k: 'email', label: 'Email' }, { k: 'contactType', label: 'Contact type (e.g. customer service)', full: true }] },
      { k: 'sameAs', label: 'Social profiles', type: 'list', full: true },
    ],
    build: (v) => ({
      '@type': v.orgType, name: v.name, alternateName: v.alternateName, url: v.url, logo: v.logo, description: v.description,
      contactPoint: v.telephone || v.email ? { '@type': 'ContactPoint', telephone: v.telephone, email: v.email, contactType: v.contactType } : undefined,
      sameAs: one(v.sameAs || []),
    }),
  },
  person: {
    label: 'Person (Social Profile, Job Information)',
    fields: [
      { k: 'name', label: 'Name' }, { k: 'url', label: 'URL' }, { k: 'image', label: 'Picture URL', full: true },
      { k: 'jobTitle', label: 'Job title' }, { k: 'worksFor', label: 'Company' },
      { k: 'description', label: 'Description', type: 'textarea', full: true },
      { k: 'sameAs', label: 'Social profiles', type: 'list', full: true },
    ],
    build: (v) => ({
      '@type': 'Person', name: v.name, url: v.url, image: v.image, jobTitle: v.jobTitle, description: v.description,
      worksFor: v.worksFor ? { '@type': 'Organization', name: v.worksFor } : undefined, sameAs: one(v.sameAs || []),
    }),
  },
  product: {
    label: 'Product (Offer, AggregateRating, Reviews)',
    fields: [
      { k: 'productType', label: '@type', type: 'select', opts: ['Product', 'ProductGroup'] },
      { k: 'name', label: 'Name' }, { k: 'images', label: 'Image URLs', type: 'list', full: true },
      { k: 'description', label: "Product's description", type: 'textarea', full: true },
      { k: 'brand', label: 'Brand' }, { k: 'manufacturer', label: 'Manufacturer' },
      { k: 'sku', label: 'SKU' }, { k: 'gtin', label: 'GTIN' }, { k: 'mpn', label: 'MPN' },
      { k: 'variants', label: 'Variant', type: 'repeat', add: 'Add variant', sub: [{ k: 'name', label: 'Name' }, { k: 'image', label: 'Image URL' }, { k: 'sku', label: 'SKU' }, { k: 'url', label: 'URL (if it has its own page)' }] },
      { group: 'Offer', fields: [
        { k: 'offerType', label: 'Offer @type', type: 'select', opts: ['Offer', 'AggregateOffer'] }, { k: 'offerUrl', label: 'URL' },
        { k: 'currency', label: 'Price currency', type: 'select', opts: CURR }, { k: 'price', label: 'Price' },
        { k: 'lowPrice', label: 'Low price (AggregateOffer)' }, { k: 'highPrice', label: 'High price (AggregateOffer)' },
        { k: 'offerCount', label: 'Number of offers' }, { k: 'priceValidUntil', label: 'Price valid until', type: 'date' },
        { k: 'availability', label: 'Availability', type: 'select', opts: AVAIL },
        { k: 'condition', label: 'Item condition', type: 'select', opts: ['', 'NewCondition', 'UsedCondition', 'RefurbishedCondition', 'DamagedCondition'] }] },
      { group: 'Aggregate rating', fields: [{ k: 'ratingValue', label: 'Rating value' }, { k: 'ratingCount', label: 'Number of ratings' },
        { k: 'bestRating', label: 'Highest value allowed' }, { k: 'worstRating', label: 'Lowest value allowed' }] },
    ],
    build: (v) => {
      const agg = v.offerType === 'AggregateOffer';
      const hasPrice = agg ? (v.lowPrice || v.price) : v.price;
      const brand = v.brand ? { '@type': 'Brand', name: v.brand } : undefined;
      const manufacturer = v.manufacturer ? { '@type': 'Organization', name: v.manufacturer } : undefined;
      const group = v.productType === 'ProductGroup';
      const variants = (v.variants || []).filter((x) => x.name);
      return {
        '@type': group ? 'ProductGroup' : 'Product', name: v.name, image: one(v.images || []), description: v.description,
        brand, manufacturer, sku: v.sku, gtin: v.gtin, mpn: v.mpn,
        productGroupID: group ? (v.sku || undefined) : undefined,
        hasVariant: group ? variants.map((x) => ({ '@type': 'Product', name: x.name, image: x.image, sku: x.sku, url: x.url, brand })) : undefined,
        // An Offer without a price is meaningless; only emit it when priced.
        offers: hasPrice ? {
          '@type': v.offerType, url: v.offerUrl, priceCurrency: v.currency,
          ...(agg ? { lowPrice: num(v.lowPrice || v.price), highPrice: num(v.highPrice), offerCount: num(v.offerCount) } : { price: num(v.price) }),
          priceValidUntil: v.priceValidUntil, availability: enumUrl(v.availability), itemCondition: enumUrl(v.condition),
        } : undefined,
        aggregateRating: v.ratingValue ? { '@type': 'AggregateRating', ratingValue: num(v.ratingValue), ratingCount: num(v.ratingCount), bestRating: num(v.bestRating), worstRating: num(v.worstRating) } : undefined,
      };
    },
  },
  recipe: {
    label: 'Recipe',
    fields: [
      { k: 'name', label: 'Name', full: true }, { k: 'description', label: "Recipe's description", type: 'textarea', full: true },
      { k: 'images', label: 'Image URLs', type: 'list', full: true }, { k: 'author', label: 'Creator' }, { k: 'datePublished', label: 'Date published', type: 'date' },
      { k: 'keywords', label: 'Keywords (comma separated)', full: true },
      { k: 'prepTime', label: 'Preparation (min)' }, { k: 'cookTime', label: 'Cooking (min)' },
      { k: 'category', label: 'Category' }, { k: 'cuisine', label: 'Cuisine' }, { k: 'yield', label: 'Servings / yield' }, { k: 'calories', label: 'Calories' },
      { k: 'videoUrl', label: 'Video URL', full: true },
      { k: 'ingredients', label: 'Ingredient', type: 'list', full: true },
      { k: 'instructions', label: 'Step', type: 'list', textarea: true, full: true },
      { group: 'Aggregate rating', fields: [{ k: 'ratingValue', label: 'Rating value' }, { k: 'ratingCount', label: 'Number of ratings' }] },
    ],
    build: (v) => {
      const p = Number(v.prepTime) || 0; const c = Number(v.cookTime) || 0;
      return {
        '@type': 'Recipe', name: v.name, description: v.description, image: one(v.images || []), author: v.author ? { '@type': 'Person', name: v.author } : undefined,
        datePublished: v.datePublished, keywords: v.keywords, prepTime: isoMin(p), cookTime: isoMin(c), totalTime: p + c ? isoMin(p + c) : undefined,
        recipeCategory: v.category, recipeCuisine: v.cuisine, recipeYield: v.yield,
        nutrition: v.calories ? { '@type': 'NutritionInformation', calories: `${v.calories} calories` } : undefined,
        recipeIngredient: v.ingredients, recipeInstructions: (v.instructions || []).map((t) => ({ '@type': 'HowToStep', text: t })),
        video: v.videoUrl ? { '@type': 'VideoObject', name: v.name, contentUrl: v.videoUrl, thumbnailUrl: (v.images || [])[0], uploadDate: v.datePublished } : undefined,
        aggregateRating: v.ratingValue ? { '@type': 'AggregateRating', ratingValue: num(v.ratingValue), ratingCount: num(v.ratingCount) } : undefined,
      };
    },
  },
  video: {
    label: 'Video',
    fields: [
      { k: 'name', label: 'Name', full: true }, { k: 'description', label: "Video's description", type: 'textarea', full: true },
      { k: 'thumbnails', label: 'Thumbnail URLs', type: 'list', full: true }, { k: 'uploadDate', label: 'Upload date', type: 'date' },
      { k: 'durationMin', label: 'Minutes' }, { k: 'durationSec', label: 'Seconds' },
      { k: 'contentUrl', label: 'Content URL', full: true }, { k: 'embedUrl', label: 'Embed URL', full: true },
    ],
    build: (v) => {
      const m = Number(v.durationMin) || 0; const s = Number(v.durationSec) || 0;
      return {
        '@type': 'VideoObject', name: v.name, description: v.description, thumbnailUrl: one(v.thumbnails || []), uploadDate: v.uploadDate,
        duration: m || s ? `PT${m ? m + 'M' : ''}${s ? s + 'S' : ''}` : undefined, contentUrl: v.contentUrl, embedUrl: v.embedUrl,
      };
    },
  },
  website: {
    label: 'Website (Sitelinks Searchbox)',
    fields: [
      { k: 'name', label: "Website's name" }, { k: 'alternateName', label: 'Alternate name' }, { k: 'url', label: 'URL', full: true },
      { k: 'searchUrl', label: 'Internal site search URL (e.g. https://example.com/search?q=)', full: true },
      { k: 'searchSuffix', label: 'Optional string after the query in the search URL', full: true },
    ],
    build: (v) => ({
      '@type': 'WebSite', name: v.name, alternateName: v.alternateName, url: v.url,
      potentialAction: v.searchUrl ? { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${v.searchUrl}{search_term_string}${v.searchSuffix || ''}` }, 'query-input': 'required name=search_term_string' } : undefined,
    }),
  },
};

export const DOCS = {
  article: { s: ['Article', 'NewsArticle', 'BlogPosting'], g: [['Article', 'article']] },
  breadcrumb: { s: ['BreadcrumbList'], g: [['Breadcrumb', 'breadcrumb']] },
  event: { s: ['Event'], g: [['Event', 'event']] },
  faq: { s: ['FAQPage'], g: [['FAQ', 'faqpage']] },
  howto: { s: ['HowTo'], g: [] },
  job: { s: ['JobPosting'], g: [['Job posting', 'job-posting']] },
  localbusiness: { s: ['LocalBusiness'], g: [['Local business', 'local-business']] },
  organization: { s: ['Organization'], g: [['Organization', 'organization']] },
  person: { s: ['Person'], g: [['Profile page', 'profile-page']] },
  product: { s: ['Product', 'ProductGroup', 'Offer', 'AggregateRating'], g: [['Product snippets', 'product-snippet'], ['Merchant listings', 'merchant-listing'], ['Product variants', 'product-variants']] },
  recipe: { s: ['Recipe'], g: [['Recipe', 'recipe']] },
  video: { s: ['VideoObject'], g: [['Video', 'video']] },
  website: { s: ['WebSite'], g: [['Site names', 'site-names']] },
};

export const flatFields = (fields) => fields.flatMap((f) => (f.group ? f.fields : [f]));

// ---------- compare helpers
export const normVal = (v) => {
  const t = String(v).trim().replace(/^http:\/\/schema\.org\//i, 'https://schema.org/');
  return /^-?\d+(\.\d+)?$/.test(t) ? String(Number(t)) : t;
};
export function flatten(o, prefix = '', out = new Map()) {
  if (o == null) return out;
  if (Array.isArray(o)) {
    if (o.every((x) => typeof x !== 'object' || x === null)) { out.set(prefix, o.map(normVal).join(' · ')); return out; }
    o.forEach((x, i) => flatten(x, i === 0 ? prefix : `${prefix}[${i + 1}]`, out)); // first item ≡ single value
    return out;
  }
  if (typeof o === 'object') {
    for (const [k, v] of Object.entries(o)) if (k !== '@context') flatten(v, prefix ? `${prefix}.${k}` : k, out);
    return out;
  }
  out.set(prefix, normVal(o));
  return out;
}
export function typeMatch(a, b) {
  const A = a.split(/,\s*/); const B = b.split(/,\s*/);
  if (A.some((x) => B.includes(x))) return 3;
  const fam = [/Product/, /Article|Posting/, /Organization|Business|Store|Corporation/, /Event/, /WebSite/, /Breadcrumb/, /FAQ/, /Person/, /Video/, /Recipe/, /Job/, /HowTo/];
  return fam.some((re) => A.some((x) => re.test(x)) && B.some((x) => re.test(x))) ? 2 : 0;
}
export const prettyPath = (k) => k.replace(/\[(\d+)\]/g, ' #$1').split('.').join(' › ');
export function isSubset(a, b) {
  if (a === b || normVal(a ?? '') === normVal(b ?? '')) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  return Object.entries(a).every(([k, v]) => isSubset(v, b[k]));
}
