const https = require("https");
const nodemailer = require("nodemailer");

const CONFIG = {
  adzuna: {
    appId: "85753863",
    appKey: "40f00ec32d56d8d483363a770a071153",
  },
  email: {
    to: "schmid.jeff@gmail.com",
    from: process.env.GMAIL_USER,
    password: process.env.GMAIL_PASS,
  },
  search: {
    titles: ["account executive", "account manager"],
    salaryMin: 50000,
    resultsPerPage: 10,
  },
};

function fetchJobs(title) {
  return new Promise((resolve, reject) => {
    const params = new URLSearchParams({
      app_id: CONFIG.adzuna.appId,
      app_key: CONFIG.adzuna.appKey,
      results_per_page: CONFIG.search.resultsPerPage,
      what: title,
      salary_min: CONFIG.search.salaryMin,
      full_time: 1,
      sort_by: "date",
      "content-type": "application/json",
    });

    const url = `https://api.adzuna.com/v1/api/jobs/us/search/1?${params}`;
    https.get(url, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          const parsed = JSON.parse(data);
          resolve(parsed.results || []);
        } catch (e) {
          resolve([]);
        }
      });
    }).on("error", reject);
  });
}

function buildEmailHTML(jobs) {
  const date = new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  
  const jobCards = jobs.map((job) => {
    const daysAgo = Math.floor((Date.now() - new Date(job.created).getTime()) / 86400000);
    const posted = daysAgo === 0 ? "Today" : daysAgo === 1 ? "Yesterday" : `${daysAgo} days ago`;
    const salary = job.salary_min
      ? `$${Math.round(job.salary_min / 1000)}k${job.salary_max ? ` – $${Math.round(job.salary_max / 1000)}k` : "+"}`
      : "Salary not listed";
    const description = job.description?.replace(/<[^>]*>/g, "").slice(0, 200) + "..." || "";

    return `
      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:20px;margin-bottom:16px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px;">
          <div>
            <h3 style="margin:0 0 4px 0;font-size:17px;color:#1a202c;">${job.title}</h3>
            <div style="color:#00a88a;font-weight:600;font-size:14px;">${job.company?.display_name || "Company"}</div>
            <div style="color:#718096;font-size:13px;margin-top:2px;">📍 ${job.location?.display_name || "Remote"} · 🕐 ${posted}</div>
          </div>
          <div style="text-align:right;">
            <div style="color:#00a88a;font-weight:700;font-size:15px;">${salary}</div>
            <div style="background:#e6fff9;color:#00a88a;border-radius:20px;padding:3px 10px;font-size:11px;font-weight:700;margin-top:4px;">⚡ ${daysAgo <= 2 ? "JUST POSTED" : "RECENT"}</div>
          </div>
        </div>
        <p style="color:#4a5568;font-size:13px;line-height:1.6;margin:12px 0;">${description}</p>
        <a href="${job.redirect_url}" style="display:inline-block;background:linear-gradient(135deg,#00d4aa,#00a8ff);color:#000;text-decoration:none;padding:10px 24px;border-radius:8px;font-weight:800;font-size:13px;">Apply Now →</a>
      </div>
    `;
  }).join("");

  return `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
    <body style="margin:0;padding:0;background:#f7fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
      <div style="max-width:600px;margin:0 auto;padding:24px 16px;">
        
        <div style="background:linear-gradient(135deg,#0a0d14,#1a2744);border-radius:16px;padding:28px;margin-bottom:24px;text-align:center;">
          <h1 style="margin:0;font-size:28px;font-weight:800;background:linear-gradient(135deg,#fff,#00d4aa);-webkit-background-clip:text;-webkit-text-fill-color:transparent;">JobRadar</h1>
          <p style="color:#a0aec0;margin:8px 0 0 0;font-size:14px;">${date}</p>
          <p style="color:#00d4aa;margin:4px 0 0 0;font-size:13px;font-weight:600;">${jobs.length} new remote jobs matched your profile</p>
        </div>

        <div style="background:#ebf8ff;border:1px solid #bee3f8;border-radius:10px;padding:14px 16px;margin-bottom:20px;font-size:13px;color:#2b6cb0;">
          💡 <strong>Speed Tip:</strong> After applying, find the hiring manager on LinkedIn and send a quick message. Small companies move fast when you show initiative.
        </div>

        ${jobCards}

        <div style="text-align:center;padding:20px;color:#a0aec0;font-size:12px;">
          JobRadar · Sending you remote AE & AM jobs daily · $50k+
        </div>
      </div>
    </body>
    </html>
  `;
}

async function sendJobEmail(jobs) {
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: CONFIG.email.from,
      pass: CONFIG.email.password,
    },
  });

  const html = buildEmailHTML(jobs);

  await transporter.sendMail({
    from: `"JobRadar" <${CONFIG.email.from}>`,
    to: CONFIG.email.to,
    subject: `🎯 ${jobs.length} New Remote Sales Jobs – ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })}`,
    html,
  });

  console.log(`✓ Email sent with ${jobs.length} jobs`);
}

async function run() {
  console.log("JobRadar starting...");
  try {
    const results = await Promise.all(CONFIG.search.titles.map(fetchJobs));
    const allJobs = results.flat();

    // Deduplicate
    const seen = new Set();
    const unique = allJobs.filter((j) => {
      if (seen.has(j.id)) return false;
      seen.add(j.id);
      return true;
    });

    // Only jobs from last 3 days
    const fresh = unique.filter((j) => {
      const days = Math.floor((Date.now() - new Date(j.created).getTime()) / 86400000);
      return days <= 3;
    });

    const jobsToSend = fresh.length > 0 ? fresh : unique.slice(0, 10);

    console.log(`Found ${jobsToSend.length} jobs`);

    if (jobsToSend.length > 0) {
      await sendJobEmail(jobsToSend);
    } else {
      console.log("No jobs found today");
    }
  } catch (err) {
    console.error("Error:", err.message);
  }
}

run();
