# DineFlow

DineFlow is a multi tenant QR restaurant ordering system built as a demonstration product.

## Demo

The current demo uses one restaurant tenant, one outlet, and numbered tables. A guest scans the table QR code, opens the shared ordering site, browses the menu, chooses modifiers, places an order, watches order status, requests the bill, and can open a generated receipt.

Staff views are available for kitchen, waiter, manager, and owner workflows.

## Architecture

The web application uses Next.js and React.

Supabase provides authentication, PostgreSQL, row level security, storage, realtime data, and transactional database functions.

Vercel hosts the web application and production deployment.

Payment and messaging providers are isolated behind server side adapters so each restaurant can be configured with its own credentials after commercial approval.

## Demo route

Use the production deployment and open the restaurant and table route for the demo tenant.

Restaurant slug: demo kitchen

Table QR token: demo table token 01

## Local setup

Install dependencies with npm install.

Create environment variables for the Supabase URL and publishable key.

Run npm run dev.

Run npm run typecheck.

Run npm run build.

## Environment

The Supabase publishable key is safe for browser use when row level security and the server authorization boundaries are correct.

Secret provider credentials must remain server side.

RESEND API credentials are configured outside the repository.

Razorpay credentials are intentionally deferred until a restaurant approves the product and provides its own merchant account.

Twilio credentials are intentionally deferred until a restaurant approves the product and provides its own messaging account.

## Repository scope

This repository contains the Next.js application source. The production database schema and transactional functions are deployed in the associated Supabase project.

