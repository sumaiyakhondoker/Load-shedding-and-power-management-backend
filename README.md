# GRIDLINE – Load Shedding & Power Management System

GRIDLINE is a power management backend designed to manage electricity distribution, load shedding schedules, outage reports, and electricity billing. The system supports three user roles: admins, technicians, and customers. Admins manage power distribution infrastructure, schedules, technician assignments, and electricity bills. Customers can view schedules, report outages, and pay electricity bills online. Technicians can manage assigned outage reports and update repair progress. The system integrates Stripe for online payments.

## Features

- **Authentication & Authorization:** JWT-based authentication, Google sign-in, and role-based access for admins, technicians, and customers.
- **Power Distribution Management:** Manage distribution zones, substations, feeders, and areas.
- **Load Shedding Management:** Create, update, publish, and manage load shedding schedules with overlapping schedule prevention.
- **Outage Reporting:** Customers can report power outages, admins can assign technicians, and technicians can update repair progress.
- **Electricity Billing:** Generate and manage electricity bills based on meter readings, tariff rates, and additional charges.
- **Tariff Management:** Create and update electricity tariff rates.
- **Payment Integration:** Stripe Checkout in test mode with webhook verification and payment status tracking.
- **Search, Filtering & Pagination:** Retrieve records efficiently through supported list endpoints.
- **User Management:** Manage user roles and profile information.
- **Audit Logs & Dashboard Statistics:** Track important system activities and view administrative statistics.
- **Validation & Error Handling:** Zod-based input validation and centralized error handling.
- **API Security:** Password hashing, rate limiting, Helmet, CORS, and protected API endpoints.

## Technologies Used

- Node.js
- Express.js
- TypeScript
- PostgreSQL
- Prisma ORM
- JWT
- bcrypt
- Zod
- Google Identity Services
- Stripe
- Postman
- Biome
- Vercel

## Getting Started

### Prerequisites

Make sure you have the following installed:

- Node.js
- pnpm
- PostgreSQL or access to a hosted PostgreSQL database

### Installation

1. Clone the repository:

   ```bash
   git clone https://github.com/sumaiyakhondoker/Load-shedding-and-power-management-backend.git
   ```

2. Navigate to the project directory:

   ```bash
   cd Load-shedding-and-power-management-backend
   ```

3. Install dependencies:

   ```bash
   pnpm install
   ```

4. Create a `.env` file using the provided example:

   ```bash
   cp .env.example .env
   ```

   Configure the database connection, JWT secrets, admin credentials, frontend URL, Google Client ID, and Stripe test credentials in `.env`. Enable demo accounts only in an appropriate assessment environment.

5. Generate the Prisma Client and apply the existing migrations to your configured database:

   ```bash
   pnpm exec prisma generate --config prisma7.config.ts
   pnpm exec prisma migrate deploy --config prisma7.config.ts
   ```

6. Seed the initial admin account:

   ```bash
   pnpm seed
   ```

7. Start the development server:

   ```bash
   pnpm dev
   ```

   The default local server URL is `http://localhost:5000`.

## API Testing

The REST API uses the `/api/v1` prefix. Import [`Gridline.postman_collection.json`](Gridline.postman_collection.json) from the project root into Postman; it appears as the **Gridline** collection. Set its `baseUrl` variable to your local or deployed backend URL before sending requests. A separate payment testing collection is available in `postman/payment.postman_collection.json`.

For local Stripe webhook testing, configure Stripe test credentials, install and authenticate the Stripe CLI as needed, and run:

```bash
pnpm dev:stripe
```

## Live Project

- **Live Backend:** https://load-shedding-backend-assignment-6.vercel.app/
- **Live Frontend:** https://load-shedding-frontend-assignment-7.vercel.app/
- **Backend Repository:** https://github.com/sumaiyakhondoker/Load-shedding-and-power-management-backend
- **Frontend Repository:** https://github.com/sumaiyakhondoker/Load-shedding-and-power-management-frontend
- **API Documentation:** https://documenter.getpostman.com/view/49558011/2sBYPwWrgJ
- **Database ER Diagram:** https://drawsql.app/teams/sumaiya-khondoker/diagrams/load-shedding-and-power-management-3

## Author

**Sumaiya Khondoker Nabila**

- GitHub: https://github.com/sumaiyakhondoker
