# EventHub – Event Management & Registration Platform

EventHub is a full-stack web application that helps organizations create, publish and manage events through a single dashboard. Organizations can customize event landing pages, build registration forms, configure free ticket categories, collect participant registrations and manage attendee information.

This project was developed as a hiring assignment for an Event Management & Registration Platform.

## 1. Project Overview

The main objective of EventHub is to simplify the complete event management process.

Instead of using separate tools for event pages, registration forms and participant management, EventHub provides these features in one application.

### Main Workflow

1. An organization creates an account and logs in.
2. The organization creates an event.
3. It customizes the event landing page.
4. It creates a registration form.
5. It configures ticket categories and capacity.
6. It publishes the event and shares its public URL.
7. Participants open the event page and register.
8. The organization manages participants and exports registration data.

## 2. Technology Stack

| Technology | Purpose |
|---|---|
| Node.js | Backend JavaScript runtime |
| Express.js | REST API and server |
| SQLite | Relational database |
| better-sqlite3 | Database operations |
| HTML | Frontend structure |
| CSS | Styling and responsive layout |
| Vanilla JavaScript | Frontend functionality |
| bcryptjs | Password hashing |
| JSON Web Token | Authentication |
| Multer | File uploads |
| Nodemailer | Confirmation emails |
| QRCode | QR ticket generation |

### Why I Chose This Stack

- **Node.js and Express:** Easy to structure backend routes and build REST APIs.
- **SQLite:** Lightweight relational database that does not require a separate database server for local development.
- **Vanilla JavaScript:** Keeps the frontend simple and avoids unnecessary build configuration.
- **JWT and bcryptjs:** Provide authentication and secure password hashing.
- **Multer:** Handles organization logos and event media uploads.

## 3. Features Implemented

### Organization Authentication
- Organization signup and login.
- Logout functionality.
- Organization name, email, phone, description and logo.
- Password hashing.
- Organization-specific dashboard and server-side event access control.

### Organization Dashboard
- Total events.
- Active events.
- Total registrations.
- Upcoming and past events.
- Recent registrations.
- Quick event creation.

### Event Management
- Create and edit events.
- Event name, description and category.
- Event date and start/end times.
- Venue and online/offline event type.
- Organizer and contact information.
- Event banner and logo uploads.
- Publish, unpublish, close, cancel and delete operations.

### Landing Page Builder
- Classic and Minimal templates.
- Customize headings and event descriptions.
- Add event highlights.
- Seven section types, including About, Schedule, Speakers, Sponsors, Venue, FAQs and Contact.
- Customize colors and fonts.
- Add, remove and reorder sections.
- Drag-and-drop section reordering.
- Preview the event page before publishing.

### Dynamic Registration Form Builder
- Add and remove custom fields.
- Mark fields as required or optional.
- Supported field types: short text, long text, email, phone, number, dropdown, radio, checkbox and date.
- Configure options for selection fields.
- Number minimum and maximum validation.
- Display the configured form on the public event page.

### Ticket Categories and Capacity
- Multiple free ticket categories.
- Configure ticket quantities.
- Set an overall event registration limit.
- Configure registration start and end dates.
- Display remaining seats.
- Automatically close registrations when capacity or the registration period is reached.

### Public Event and Participant Registration
- Generate a unique event URL.
- Public event pages accessible without login.
- Participant registration and ticket selection.
- Store registration details in the database.
- Generate unique registration IDs.
- Display a registration confirmation page.
- Generate downloadable QR-code tickets.
- Send confirmation emails when SMTP is configured.

### Participant Management
- View participant information.
- Search by name, email or phone.
- Filter registrations by ticket category and date.
- View registration details.
- Export participant data to CSV.
- View registration statistics by ticket category.
- View registrations over time.

### Admin Panel
- Separate admin login.
- View organizations and events.
- View total registrations across the platform.
- Activate or deactivate organizations.
- Take down inappropriate events.

## 4. Project Architecture

The application follows a simple client-server architecture.

```text
              EventHub Application
                       |
          +------------+------------+
          |                         |
     Frontend                    Backend
          |                         |
   +------+------+            Express.js
   |      |      |                  |
 Admin  Org   Public Page       API Routes
 Page  Page   Event Page            |
          |                         |
          +-------------------------+
                       |
                  SQLite Database
                       |
        +--------------+--------------+
        |              |              |
     Orgs           Events         Tickets
                                      |
                                 Registrations
```

## 5. Database Design

The application uses SQLite with the following main tables:

| Table | Purpose |
|---|---|
| orgs | Stores organization accounts and profile information |
| events | Stores event details, page configuration and registration form definitions |
| tickets | Stores event ticket categories and quantities |
| registrations | Stores participant information, selected tickets and registration data |

### Relationships

- One organization can create multiple events.
- One event can have multiple ticket categories.
- One event can have multiple registrations.
- Registrations are associated with their selected ticket category.

### Data Storage

- Event theme, sections and form field definitions are stored as JSON in the events table.
- Custom participant answers are stored as JSON in registrations.
- Participant name, email and phone are stored in searchable columns.
- Duplicate registration using the same email for an event is prevented.

## 6. Security

- Passwords are hashed using bcryptjs.
- JWT authentication uses an HTTP-only cookie.
- Organizer routes enforce organization ownership on the server.
- Input validation is performed on the server.
- Uploaded images have MIME-type restrictions and a 2 MB size limit.
- Uploaded files use randomly generated names.
- HTML output is escaped.
- CSV export protects against spreadsheet formula injection.
- Sensitive configuration is stored in `.env`.



## 7. Conclusion

EventHub brings event creation, landing page customization, participant registration, ticket capacity management and attendee tracking together in one platform.

The project demonstrates practical implementation of full-stack development, REST APIs, database design, authentication, server-side access control and dynamic frontend functionality.
