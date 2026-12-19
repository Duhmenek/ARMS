const fs = require('fs');
const docx = require('docx');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  Header, Footer, AlignmentType, HeadingLevel, BorderStyle, WidthType,
  ShadingType, ImageRun, PageBreak, TableCellMargin
} = docx;

// Helper to convert image path to buffer
const imgBuffer = (path) => fs.readFileSync(path);

const doc = new Document({
  sections: [
    {
      properties: {
        page: {
          size: { width: 12240, height: 15840 }, // US Letter
          margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 }, // 1 inch
        },
      },
      headers: {
        default: new Header({
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({ text: "ARMS · ARCHIVE ROOM MANAGEMENT SYSTEM | USER MANUAL V2.6.4", size: 16, color: "555555", font: "Arial" })
              ]
            })
          ]
        })
      },
      footers: {
        default: new Footer({
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({ text: "ADSIA LOGISTICS, INC. — CONFIDENTIAL INTERNAL DOCUMENT", size: 16, color: "777777", font: "Arial" })
              ]
            })
          ]
        })
      },
      children: [
        // COVER PAGE
        new Paragraph({
          spacing: { before: 1800, after: 200 },
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({ text: "ADSIA LOGISTICS, INC.", size: 28, bold: true, color: "0A5C1D", font: "Arial" })
          ]
        }),
        new Paragraph({
          spacing: { before: 100, after: 400 },
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({ text: "ARCHIVE ROOM MANAGEMENT SYSTEM (ARMS)", size: 44, bold: true, color: "111111", font: "Arial" })
          ]
        }),
        new Paragraph({
          spacing: { before: 0, after: 800 },
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({ text: "COMPLETE SYSTEM USER MANUAL & OPERATIONS GUIDE", size: 24, color: "555555", font: "Arial" })
          ]
        }),
        new Paragraph({
          spacing: { before: 1200, after: 200 },
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({ text: "Version 2.6.4 (Production Release)", size: 20, bold: true, color: "222222", font: "Arial" })
          ]
        }),
        new Paragraph({
          spacing: { before: 100, after: 200 },
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({ text: "Publication Date: December 15, 2026", size: 20, color: "555555", font: "Arial" })
          ]
        }),
        new Paragraph({
          spacing: { before: 100, after: 0 },
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({ text: "Author: ADSIAIT Archive Operations Team", size: 18, italic: true, color: "777777", font: "Arial" })
          ]
        }),
        new Paragraph({ children: [new PageBreak()] }),

        // TABLE OF CONTENTS / OVERVIEW
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          children: [new TextRun({ text: "1. System Overview & Executive Summary", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "The Archive Room Management System (ARMS) is an enterprise-grade, secure on-premise warehouse archive portal developed exclusively for ADSIA Logistics, Inc. ARMS orchestrates the complete lifecycle of physical archive records—from inbound delivery logging and NPI material SKU validation to hierarchical month/week/bin storage organization, physical borrowing workflows, pull-out requisitions, retention compliance audits, and real-time activity monitoring.", font: "Arial", size: 22, color: "333333" })
          ]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "Designed for high-security environments, ARMS implements rigorous server-side security policies, including Argon2/bcrypt password hashing, stateless HttpOnly signed session cookies, strict CORS and Origin checks, request header validation, and role-based access control (RBAC) across four distinct operational tiers.", font: "Arial", size: 22, color: "333333" })
          ]
        }),

        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          children: [new TextRun({ text: "1.1 Key Architecture & Technology Stack", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 80, after: 80 },
          children: [
            new TextRun({ text: "• Frontend: ", bold: true, font: "Arial", size: 22 }, new TextRun({ text: "React 18, TypeScript, Vite, Tailwind CSS with Lucide React iconography and tab-based SPA navigation.", font: "Arial", size: 22 }))
          ]
        }),
        new Paragraph({
          spacing: { before: 80, after: 80 },
          children: [
            new TextRun({ text: "• Backend: ", bold: true, font: "Arial", size: 22 }, new TextRun({ text: "Node.js (v22.13+) with Express 5 REST API architecture.", font: "Arial", size: 22 }))
          ]
        }),
        new Paragraph({
          spacing: { before: 80, after: 80 },
          children: [
            new TextRun({ text: "• Database: ", bold: true, font: "Arial", size: 22 }, new TextRun({ text: "Embedded SQLite via node:sqlite DatabaseSync with strict foreign key constraints, triggers, and automated schema migrations.", font: "Arial", size: 22 }))
          ]
        }),
        new Paragraph({
          spacing: { before: 80, after: 180 },
          children: [
            new TextRun({ text: "• Master Data: ", bold: true, font: "Arial", size: 22 }, new TextRun({ text: "Automated NPI Material SKU seed sync from enterprise inventory files (NPI SKUs.xlsx).", font: "Arial", size: 22 }))
          ]
        }),

        // SECTION 2: USER ROLES & PERMISSIONS
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          children: [new TextRun({ text: "2. User Roles & Permission Matrix (RBAC)", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "ARMS enforces granular role-based access control (RBAC). Every user account is assigned one of four operational roles, governing dashboard visibility, log entry creation, record deletion, storage configuration, and administrative overrides.", font: "Arial", size: 22, color: "333333" })
          ]
        }),

        // Table for RBAC
        new Table({
          columnWidths: [2200, 3200, 6800],
          rows: [
            new TableRow({
              tableHeader: true,
              children: [
                new TableCell({ shading: { fill: "0A5C1D", type: ShadingType.CLEAR }, children: [new Paragraph({ children: [new TextRun({ text: "Role Identifier", bold: true, color: "FFFFFF", size: 20, font: "Arial" })] })] }),
                new TableCell({ shading: { fill: "0A5C1D", type: ShadingType.CLEAR }, children: [new Paragraph({ children: [new TextRun({ text: "Display Name", bold: true, color: "FFFFFF", size: 20, font: "Arial" })] })] }),
                new TableCell({ shading: { fill: "0A5C1D", type: ShadingType.CLEAR }, children: [new Paragraph({ children: [new TextRun({ text: "Key Privileges & Operational Scope", bold: true, color: "FFFFFF", size: 20, font: "Arial" })] })] }),
              ]
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "encoder", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Encoder / Staff", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Creates inbound/outbound daily log entries, searches records, requests physical borrows. Cannot configure storage or delete records.", size: 20, font: "Arial" })] })] }),
              ]
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "custodian", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Archive Custodian", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Manages physical folder check-ins/check-outs, inspects bin utilization, processes physical borrow releases and returns.", size: 20, font: "Arial" })] })] }),
              ]
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "management", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Management", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Approves/rejects borrow requisitions, reviews retention compliance, configures storage locations, views executive audit reports.", size: 20, font: "Arial" })] })] }),
              ]
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "admin", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Administrator", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Full system control. Manages user accounts, performs master data imports, executes record deletions and system overrides.", size: 20, font: "Arial" })] })] }),
              ]
            }),
          ]
        }),

        new Paragraph({ children: [new PageBreak()] }),

        // SECTION 3: GETTING STARTED & INTERFACE LAYOUT
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          children: [new TextRun({ text: "3. Getting Started & Interface Layout", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "Users access ARMS by navigating to the secure server URL in any modern web browser (Chrome, Edge, Firefox, Safari). Upon loading, the minimalist authentication view presents secure credential entry fields.", font: "Arial", size: 22, color: "333333" })
          ]
        }),

        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          children: [new TextRun({ text: "3.1 Authentication & Security Controls", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 80, after: 80 },
          children: [
            new TextRun({ text: "• Rate Limiting: ", bold: true, font: "Arial", size: 22 }, new TextRun({ text: "Login attempts are strictly limited to 10 failed tries per 15-minute window per IP address, preventing brute-force attacks.", font: "Arial", size: 22 }))
          ]
        }),
        new Paragraph({
          spacing: { before: 80, after: 80 },
          children: [
            new TextRun({ text: "• Session Management: ", bold: true, font: "Arial", size: 22 }, new TextRun({ text: "Successful authentication issues an HttpOnly, SameSite=Lax session cookie (arms_session) tied to SHA-256 hashed tokens.", font: "Arial", size: 22 }))
          ]
        }),
        new Paragraph({
          spacing: { before: 80, after: 180 },
          children: [
            new TextRun({ text: "• Password Policy: ", bold: true, font: "Arial", size: 22 }, new TextRun({ text: "Local user accounts require a minimum password length of 12 characters with alphanumeric and special character complexity.", font: "Arial", size: 22 }))
          ]
        }),

        // Screenshot: Login
        fs.existsSync('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/login.png') ?
          new Paragraph({
            spacing: { before: 100, after: 100 },
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/login.png'), transformation: { width: 550, height: 343 }, type: "png" })
            ]
          }) : new Paragraph({ children: [] }),
        new Paragraph({
          spacing: { before: 60, after: 180 },
          alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: "Figure 1: ARMS Secure Sign-In Portal", size: 18, italic: true, color: "555555", font: "Arial" })]
        }),

        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          children: [new TextRun({ text: "3.2 Main Dashboard & Navigation Sidebar", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "Once authenticated, users are presented with the primary workspace featuring a dark green vertical navigation sidebar on the left and the main content canvas on the right. The top header displays active user credentials, role badge, and real-time Live Sync status.", font: "Arial", size: 22, color: "333333" })
          ]
        }),

        // Screenshot: Dashboard
        fs.existsSync('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/dashboard-populated.png') ?
          new Paragraph({
            spacing: { before: 100, after: 100 },
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/dashboard-populated.png'), transformation: { width: 550, height: 343 }, type: "png" })
            ]
          }) : new Paragraph({ children: [] }),
        new Paragraph({
          spacing: { before: 60, after: 180 },
          alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: "Figure 2: Executive Dashboard & Metrics Overview", size: 18, italic: true, color: "555555", font: "Arial" })]
        }),

        new Paragraph({ children: [new PageBreak()] }),

        // SECTION 4: STEP-BY-STEP OPERATIONAL GUIDES
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          children: [new TextRun({ text: "4. Step-by-Step Operational Guides", font: "Arial", bold: true, color: "0A5C1D" })]
        }),

        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          children: [new TextRun({ text: "4.1 Daily Log Book Module (Inbound & Outbound)", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "The Log Book module manages incoming archive deliveries and outgoing dispatches. Users select either 'Inbound' (Authority to Receive form generation) or 'Outbound' (Activity Report dispatch tracking) from the transaction type selector.", font: "Arial", size: 22, color: "333333" })
          ]
        }),

        // Screenshot: Logbook Inbound
        fs.existsSync('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/logbook-inbound.png') ?
          new Paragraph({
            spacing: { before: 100, after: 100 },
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/logbook-inbound.png'), transformation: { width: 550, height: 343 }, type: "png" })
            ]
          }) : new Paragraph({ children: [] }),
        new Paragraph({
          spacing: { before: 60, after: 180 },
          alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: "Figure 3: Daily Log Book - Inbound Delivery Entry", size: 18, italic: true, color: "555555", font: "Arial" })]
        }),

        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          children: [new TextRun({ text: "4.2 Find File & Hierarchical Bin Manager", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "The Find File module provides lightning-fast search and hierarchical folder navigation across Month BINs, Week 1–4 sub-folders, and 7 sequential physical file slots per week (capacity 28 files per month bin).", font: "Arial", size: 22, color: "333333" })
          ]
        }),

        // Screenshot: Find File results & drawer
        fs.existsSync('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/findfile-results.png') ?
          new Paragraph({
            spacing: { before: 100, after: 100 },
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/findfile-results.png'), transformation: { width: 550, height: 343 }, type: "png" })
            ]
          }) : new Paragraph({ children: [] }),
        new Paragraph({
          spacing: { before: 60, after: 180 },
          alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: "Figure 4: Find File Search Results & Filtering", size: 18, italic: true, color: "555555", font: "Arial" })]
        }),

        new Paragraph({ children: [new PageBreak()] }),

        // Screenshot: Record Drawer
        fs.existsSync('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/findfile-record-drawer.png') ?
          new Paragraph({
            spacing: { before: 100, after: 100 },
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/findfile-record-drawer.png'), transformation: { width: 550, height: 343 }, type: "png" })
            ]
          }) : new Paragraph({ children: [] }),
        new Paragraph({
          spacing: { before: 60, after: 180 },
          alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: "Figure 5: Record Inspection Drawer & Action Controls", size: 18, italic: true, color: "555555", font: "Arial" })]
        }),

        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          children: [new TextRun({ text: "4.3 Notifications & Borrow Approvals", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "Management and Admin users review physical borrow requisitions in the Notifications center. Approvals automatically update record status to 'Borrowed' and lock the corresponding physical slot.", font: "Arial", size: 22, color: "333333" })
          ]
        }),

        // Screenshot: Notifications
        fs.existsSync('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/notifications-list.png') ?
          new Paragraph({
            spacing: { before: 100, after: 100 },
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/notifications-list.png'), transformation: { width: 550, height: 343 }, type: "png" })
            ]
          }) : new Paragraph({ children: [] }),
        new Paragraph({
          spacing: { before: 60, after: 180 },
          alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: "Figure 6: Notification Center & Borrow Requisition Review", size: 18, italic: true, color: "555555", font: "Arial" })]
        }),

        new Paragraph({ children: [new PageBreak()] }),

        // SECTION 5: BUTTON & ACTION DIRECTORY
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          children: [new TextRun({ text: "5. Complete Button & Action Reference Directory", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "The following directory catalogues every interactive button, modal action, and navigation control within the ARMS application interface.", font: "Arial", size: 22, color: "333333" })
          ]
        }),

        new Table({
          columnWidths: [3000, 3000, 6200],
          rows: [
            new TableRow({
              tableHeader: true,
              children: [
                new TableCell({ shading: { fill: "0A5C1D", type: ShadingType.CLEAR }, children: [new Paragraph({ children: [new TextRun({ text: "Button / Control Label", bold: true, color: "FFFFFF", size: 20, font: "Arial" })] })] }),
                new TableCell({ shading: { fill: "0A5C1D", type: ShadingType.CLEAR }, children: [new Paragraph({ children: [new TextRun({ text: "Location / View", bold: true, color: "FFFFFF", size: 20, font: "Arial" })] })] }),
                new TableCell({ shading: { fill: "0A5C1D", type: ShadingType.CLEAR }, children: [new Paragraph({ children: [new TextRun({ text: "Exact System Behavior & Access Rules", bold: true, color: "FFFFFF", size: 20, font: "Arial" })] })] }),
              ]
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Search", size: 18, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Find File View", size: 18, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Executes multi-parameter database query across unique codes, ARMS refs, POs, and borrower names.", size: 18, font: "Arial" })] })] }),
              ]
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Requisition / Pull Out", size: 18, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Record Detail Drawer", size: 18, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Opens the physical borrow request workflow modal for management approval.", size: 18, font: "Arial" })] })] }),
              ]
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Mark as Borrowed", size: 18, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Record Detail Drawer", size: 18, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Custodian/Admin action to directly check out physical file and lock bin slot.", size: 18, font: "Arial" })] })] }),
              ]
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Print Record Sheet", size: 18, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Record Detail Drawer", size: 18, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Generates official printable document sheet with barcodes and audit metadata.", size: 18, font: "Arial" })] })] }),
              ]
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Save Entry", size: 18, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Log Book View", size: 18, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Validates input fields, generates 8-digit unique code / reference, and commits log entry.", size: 18, font: "Arial" })] })] }),
              ]
            }),
          ]
        }),

        new Paragraph({ children: [new PageBreak()] }),

        // SECTION 6: SYSTEM MESSAGES & TROUBLESHOOTING
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          children: [new TextRun({ text: "6. System Messages, Alerts & Troubleshooting", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "ARMS provides clear inline feedback and alert banners for operational events, validation failures, and security exceptions.", font: "Arial", size: 22, color: "333333" })
          ]
        }),
        new Paragraph({
          spacing: { before: 80, after: 80 },
          children: [
            new TextRun({ text: "• 'Invalid username or password': ", bold: true, font: "Arial", size: 22 }, new TextRun({ text: "Triggered upon authentication failure. Verify credentials or contact administrator.", font: "Arial", size: 22 }))
          ]
        }),
        new Paragraph({
          spacing: { before: 80, after: 80 },
          children: [
            new TextRun({ text: "• 'Too many sign-in attempts. Try again later': ", bold: true, font: "Arial", size: 22 }, new TextRun({ text: "Rate limit reached (10 tries / 15 mins). Wait for the cooldown window to expire.", font: "Arial", size: 22 }))
          ]
        }),
        new Paragraph({
          spacing: { before: 80, after: 80 },
          children: [
            new TextRun({ text: "• 'Bin capacity exceeded (Max 7 files per week)': ", bold: true, font: "Arial", size: 22 }, new TextRun({ text: "Weekly bin slot limit reached. Select an alternate week sub-folder.", font: "Arial", size: 22 }))
          ]
        }),
      ],
    },
  ],
});

Packer.toBuffer(doc).then((buffer) => {
  fs.writeFileSync('C:/Users/ITAdministrator/Source/Repos/ARMS/ARMS_User_Manual.docx', buffer);
  console.log('Successfully generated ARMS_User_Manual.docx in project root.');
});
