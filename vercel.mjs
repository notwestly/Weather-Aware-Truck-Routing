// Optional Vite deployment. The Render service already hosts the entire app.
const origin = process.env.ROUTECAST_ORIGIN?.trim().replace(/\/$/, "");
if (!origin || !/^https:\/\/[a-z0-9-]+\.onrender\.com$/i.test(origin)) {
  throw new Error("Set ROUTECAST_ORIGIN to your Render service's public HTTPS URL.");
}

export const config = {
  framework: "vite",
  buildCommand: "npm run build",
  outputDirectory: "dist",
  rewrites: [{ source: "/api/:path*", destination: `${origin}/api/:path*` }],
};
