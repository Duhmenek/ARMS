const fs = require('fs');
const docx = require('docx');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  Header, Footer, AlignmentType, HeadingLevel, BorderStyle, WidthType,
  ShadingType, ImageRun, PageBreak
} = docx;

const imgBuffer = (path) => {
  try {
    return fs.readFileSync(path);
  } catch (e) {
    return null;
  }
};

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
                new TextRun({ text: "ARMS · ARCHIVE ROOM MANAGEMENT SYSTEM | VISUAL USER MANUAL V2.6.4", size: 16, color: "555555", font: "Arial" })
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
                new TextRun({ text: "ADSIA LOGISTICS, INC. — CONFIDENTIAL INTERNAL DOCUMENT — PAGE ", size: 16, color: "777777", font: "Arial" })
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
            new TextRun({ text: "ARCHIVE ROOM MANAGEMENT SYSTEM (ARMS)", size: 42, bold: true, color: "111111", font: "Arial" })
          ]
        }),
        new Paragraph({
          spacing: { before: 0, after: 800 },
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({ text: "VISUAL STEP-BY-STEP HOW-TO GUIDE & OPERATIONAL MANUAL", size: 22, color: "555555", font: "Arial" })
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

        // SECTION 1: SYSTEM OVERVIEW & RBAC
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          children: [new TextRun({ text: "1. System Overview & Role-Based Access Control", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "The Archive Room Management System (ARMS) is the enterprise archive portal for ADSIA Logistics, Inc. ARMS governs inbound deliveries, NPI SKU validation, hierarchical bin storage, physical borrow workflows, and pull-out requisitions.", font: "Arial", size: 22, color: "333333" })
          ]
        }),

        // RBAC Table
        new Table({
          columnWidths: [2200, 3200, 6800],
          rows: [
            new TableRow({
              tableHeader: true,
              children: [
                new TableCell({ shading: { fill: "0A5C1D", type: ShadingType.CLEAR }, children: [new Paragraph({ children: [new TextRun({ text: "Role", bold: true, color: "FFFFFF", size: 20, font: "Arial" })] })] }),
                new TableCell({ shading: { fill: "0A5C1D", type: ShadingType.CLEAR }, children: [new Paragraph({ children: [new TextRun({ text: "Display Name", bold: true, color: "FFFFFF", size: 20, font: "Arial" })] })] }),
                new TableCell({ shading: { fill: "0A5C1D", type: ShadingType.CLEAR }, children: [new Paragraph({ children: [new TextRun({ text: "Operational Permissions & Scope", bold: true, color: "FFFFFF", size: 20, font: "Arial" })] })] }),
              ]
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "encoder", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Encoder / Staff", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Creates inbound/outbound daily logs, searches records, requests borrows. No storage config.", size: 20, font: "Arial" })] })] }),
              ]
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "custodian", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Archive Custodian", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Manages folder check-ins/check-outs, inspects bin utilization, processes physical borrow releases.", size: 20, font: "Arial" })] })] }),
              ]
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "management", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Management", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Approves/rejects borrow requisitions, configures storage locations, views executive audit reports.", size: 20, font: "Arial" })] })] }),
              ]
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "admin", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Administrator", size: 20, font: "Arial" })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Full system control. User accounts management, master data imports, and record deletions.", size: 20, font: "Arial" })] })] }),
              ]
            }),
          ]
        }),

        new Paragraph({ children: [new PageBreak()] }),

        // SECTION 2: GETTING STARTED & AUTHENTICATION
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          children: [new TextRun({ text: "2. Getting Started & Authentication", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "Access ARMS via the secure browser URL. The sign-in interface requires authorized credentials backed by strict rate limiting (10 attempts per 15 minutes per IP).", font: "Arial", size: 22, color: "333333" })
          ]
        }),

        // Visual Step 1: Login Email
        new Paragraph({
          heading: HeadingLevel.HEADING_3,
          children: [new TextRun({ text: "Step 2.1: Entering Credentials & Signing In", font: "Arial", bold: true, color: "333333" })]
        }),
        new Paragraph({
          spacing: { before: 60, after: 60 },
          children: [
            new TextRun({ text: "1. Locate the Email and Password input fields on the center login card.", font: "Arial", size: 22 }),
          ]
        }),
        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-login-email.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 60, after: 60 },
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-login-email.png'), transformation: { width: 350, height: 120 }, type: "png" })
            ]
          })
        ] : []),
        new Paragraph({
          spacing: { before: 60, after: 60 },
          children: [
            new TextRun({ text: "2. Click the Sign In action button to submit credentials and establish an HttpOnly session.", font: "Arial", size: 22 }),
          ]
        }),
        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-login-button.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 60, after: 60 },
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-login-button.png'), transformation: { width: 200, height: 100 }, type: "png" })
            ]
          })
        ] : []),

        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/login.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 100, after: 60 },
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/login.png'), transformation: { width: 500, height: 312 }, type: "png" })
            ]
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 40, after: 140 },
            children: [new TextRun({ text: "Figure 2.1: Full Login Portal Interface", size: 18, italic: true, color: "555555", font: "Arial" })]
          })
        ] : []),

        new Paragraph({ children: [new PageBreak()] }),

        // SECTION 3: DASHBOARD & NAVIGATION
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          children: [new TextRun({ text: "3. Dashboard & Navigation", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "The primary dashboard provides real-time metrics, system health indicators, and quick navigation across modules using the dark green sidebar.", font: "Arial", size: 22, color: "333333" })
          ]
        }),

        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-nav-dashboard.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 60, after: 60 },
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-nav-dashboard.png'), transformation: { width: 300, height: 100 }, type: "png" })
            ]
          })
        ] : []),

        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/dashboard-populated.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 100, after: 60 },
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/dashboard-populated.png'), transformation: { width: 520, height: 325 }, type: "png" })
            ]
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 40, after: 140 },
            children: [new TextRun({ text: "Figure 3.1: Executive Dashboard with Populated Activity & Metrics", size: 18, italic: true, color: "555555", font: "Arial" })]
          })
        ] : []),

        new Paragraph({ children: [new PageBreak()] }),

        // SECTION 4: DAILY LOG BOOK OPERATIONS
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          children: [new TextRun({ text: "4. Daily Log Book Operations", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "The Log Book records inbound deliveries and outbound dispatches with strict validation rules and automatic serial generation.", font: "Arial", size: 22, color: "333333" })
          ]
        }),

        new Paragraph({
          heading: HeadingLevel.HEADING_3,
          children: [new TextRun({ text: "Step 4.1: Creating an Inbound Delivery Log", font: "Arial", bold: true, color: "333333" })]
        }),
        new Paragraph({
          spacing: { before: 60, after: 60 },
          children: [new TextRun({ text: "1. Select 'Inbound' from the transaction type dropdown selector.", font: "Arial", size: 22 })]
        }),
        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-logbook-select.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 60, after: 60 },
            children: [new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-logbook-select.png'), transformation: { width: 300, height: 100 }, type: "png" })]
          })
        ] : []),
        new Paragraph({
          spacing: { before: 60, after: 60 },
          children: [new TextRun({ text: "2. Fill out required fields (Material Doc, Delivery PO, Quantity, Storage Bin) and click Save Entry.", font: "Arial", size: 22 })]
        }),
        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-logbook-save.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 60, after: 60 },
            children: [new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-logbook-save.png'), transformation: { width: 250, height: 100 }, type: "png" })]
          })
        ] : []),

        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/logbook-inbound.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 100, after: 60 },
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/logbook-inbound.png'), transformation: { width: 520, height: 325 }, type: "png" })
            ]
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 40, after: 140 },
            children: [new TextRun({ text: "Figure 4.1: Daily Log Book Inbound Form & Records Table", size: 18, italic: true, color: "555555", font: "Arial" })]
          })
        ] : []),

        new Paragraph({ children: [new PageBreak()] }),

        // SECTION 5: FIND FILE & RECORD MANAGEMENT
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          children: [new TextRun({ text: "5. Find File & Record Management", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "Search records, navigate hierarchical bin folders, inspect record metadata, and execute borrow requests or pull-out requisitions.", font: "Arial", size: 22, color: "333333" })
          ]
        }),

        new Paragraph({
          heading: HeadingLevel.HEADING_3,
          children: [new TextRun({ text: "Step 5.1: Searching and Inspecting Records", font: "Arial", bold: true, color: "333333" })]
        }),
        new Paragraph({
          spacing: { before: 60, after: 60 },
          children: [new TextRun({ text: "1. Type search queries into the Find File search bar and click Search.", font: "Arial", size: 22 })]
        }),
        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-findfile-search.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 60, after: 60 },
            children: [new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-findfile-search.png'), transformation: { width: 350, height: 100 }, type: "png" })]
          })
        ] : []),

        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/findfile-results.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 100, after: 60 },
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/findfile-results.png'), transformation: { width: 520, height: 325 }, type: "png" })
            ]
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 40, after: 140 },
            children: [new TextRun({ text: "Figure 5.1: Find File Search Results Table", size: 18, italic: true, color: "555555", font: "Arial" })]
          })
        ] : []),

        new Paragraph({ children: [new PageBreak()] }),

        // Record Drawer Actions
        new Paragraph({
          heading: HeadingLevel.HEADING_3,
          children: [new TextRun({ text: "Step 5.2: Record Drawer Actions (Borrow & Pull-Out)", font: "Arial", bold: true, color: "333333" })]
        }),
        new Paragraph({
          spacing: { before: 60, after: 60 },
          children: [new TextRun({ text: "Clicking any record opens the Detail Drawer with action controls:", font: "Arial", size: 22 })]
        }),

        new Paragraph({
          spacing: { before: 40, after: 40 },
          children: [new TextRun({ text: "• Requisition / Pull Out: Opens physical borrow request workflow.", bold: true, font: "Arial", size: 20 })]
        }),
        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-drawer-pullout.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 40, after: 40 },
            children: [new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-drawer-pullout.png'), transformation: { width: 300, height: 90 }, type: "png" })]
          })
        ] : []),

        new Paragraph({
          spacing: { before: 40, after: 40 },
          children: [new TextRun({ text: "• Mark as Borrowed: Directly marks file checked out and locks slot.", bold: true, font: "Arial", size: 20 })]
        }),
        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-drawer-borrow.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 40, after: 40 },
            children: [new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-drawer-borrow.png'), transformation: { width: 300, height: 90 }, type: "png" })]
          })
        ] : []),

        new Paragraph({
          spacing: { before: 40, after: 40 },
          children: [new TextRun({ text: "• Print Record Sheet: Generates official printable document sheet.", bold: true, font: "Arial", size: 20 })]
        }),
        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-drawer-print.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 40, after: 40 },
            children: [new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-drawer-print.png'), transformation: { width: 300, height: 90 }, type: "png" })]
          })
        ] : []),

        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/findfile-record-drawer.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 100, after: 60 },
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/findfile-record-drawer.png'), transformation: { width: 520, height: 325 }, type: "png" })
            ]
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 40, after: 140 },
            children: [new TextRun({ text: "Figure 5.2: Record Inspection Drawer", size: 18, italic: true, color: "555555", font: "Arial" })]
          })
        ] : []),

        new Paragraph({ children: [new PageBreak()] }),

        // SECTION 6: REPORTS & SYSTEM MESSAGES
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          children: [new TextRun({ text: "6. Reports & System Troubleshooting", font: "Arial", bold: true, color: "0A5C1D" })]
        }),
        new Paragraph({
          spacing: { before: 120, after: 120 },
          children: [
            new TextRun({ text: "Export operational CSV audit reports and review system alert messages for troubleshooting.", font: "Arial", size: 22, color: "333333" })
          ]
        }),

        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-reports-csv.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 60, after: 60 },
            children: [new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/crops/crop-reports-csv.png'), transformation: { width: 300, height: 100 }, type: "png" })]
          })
        ] : []),

        ...(imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/reports-dashboard.png') ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 100, after: 60 },
            children: [
              new ImageRun({ data: imgBuffer('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/reports-dashboard.png'), transformation: { width: 520, height: 325 }, type: "png" })
            ]
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 40, after: 140 },
            children: [new TextRun({ text: "Figure 6.1: Reports & Executive Download Center", size: 18, italic: true, color: "555555", font: "Arial" })]
          })
        ] : []),

      ],
    },
  ],
});

Packer.toBuffer(doc).then((buffer) => {
  fs.writeFileSync('C:/Users/ITAdministrator/Source/Repos/ARMS/ARMS_User_Manual.docx', buffer);
  console.log('Successfully generated visual-first ARMS_User_Manual.docx.');
});
