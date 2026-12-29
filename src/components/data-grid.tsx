'use client';

import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AgGridReact } from 'ag-grid-react';
import {
  AllCommunityModule,
  ModuleRegistry,
  themeMaterial,
  type ColDef,
  type GetRowIdParams,
  type GridApi,
  type RowClassParams,
} from 'ag-grid-community';
import ValuesFilter from './values-filter';

ModuleRegistry.registerModules([AllCommunityModule]);

/** Material look in the dashboard's colours: zebra rows, green accent. */
const theme = themeMaterial.withParams({
  fontFamily: 'inherit',
  fontSize: 13,
  headerFontSize: 12,
  headerFontWeight: 600,
  // Colours from the page's tokens, so the light and dark themes both apply.
  foregroundColor: 'var(--color-ink)',
  headerTextColor: 'var(--color-ink)',
  backgroundColor: 'var(--color-paper-sunk)',
  headerBackgroundColor: 'var(--grid-head)',
  oddRowBackgroundColor: 'var(--grid-odd)',
  rowHoverColor: 'var(--grid-hover)',
  selectedRowBackgroundColor: 'var(--grid-selected)',
  accentColor: 'var(--color-accent)',
  borderColor: 'var(--grid-line)',
  // Lines between the columns and round the table (Giorgi, 24.12).
  columnBorder: true,
  headerColumnBorder: true,
  wrapperBorder: { color: 'var(--color-rule-strong)', width: 1 },
  wrapperBorderRadius: 12,
  spacing: 6,
  rowHeight: 40,
  headerHeight: 44,
});
/** A long register: thin rows, as many as fit (Giorgi, 24.12). */
const thin = theme.withParams({ fontSize: 12, spacing: 4, rowHeight: 24, headerHeight: 30 });

/** Georgian words of the column menus and filters. */
const KA: Record<string, string> = {
  applyFilter: 'გამოყენება',
  clearFilter: 'გასუფთავება',
  resetFilter: 'განულება',
  cancelFilter: 'გაუქმება',
  filterOoo: 'ფილტრი…',
  empty: 'აირჩიე',
  equals: 'ტოლია',
  notEqual: 'არ უდრის',
  lessThan: 'ნაკლები',
  greaterThan: 'მეტი',
  inRange: 'შუალედში',
  inRangeStart: 'დან',
  inRangeEnd: 'მდე',
  lessThanOrEqual: 'ნაკლები ან ტოლი',
  greaterThanOrEqual: 'მეტი ან ტოლი',
  contains: 'შეიცავს',
  notContains: 'არ შეიცავს',
  startsWith: 'იწყება',
  endsWith: 'მთავრდება',
  blank: 'ცარიელი',
  notBlank: 'არა ცარიელი',
  before: 'მანამდე',
  after: 'შემდეგ',
  andCondition: 'და',
  orCondition: 'ან',
  noRowsToShow: 'ჩანაწერი არ არის',
  loadingOoo: 'იტვირთება…',
  page: 'გვერდი',
  of: '/',
  to: '–',
  pageSizeSelectorLabel: 'გვერდზე:',
  sortAscending: 'ზრდადი',
  sortDescending: 'კლებადი',
  sortUnSort: 'სორტის მოხსნა',
  pinColumn: 'მიმაგრება',
  autosizeThisColumn: 'ზომის მორგება',
  autosizeAllColumns: 'ყველა სვეტის მორგება',
  resetColumns: 'სვეტების განულება',
  columnFilter: 'ფილტრი',
};

/**
 * One data table for the manager module (AG Grid Community, Material theme):
 * zebra rows, sort and a filter in every column header (text columns list
 * their values), a quick search over all columns, "clear all filters", CSV download and an optional totals row pinned at the bottom.
 */
export default function DataGrid<T extends object>({
  rows,
  columns,
  height = 560,
  totals,
  totalsOf,
  pinnedTop,
  fileName = 'table',
  rowId,
  rowClass,
  search = true,
  toolbar,
  context,
  rowHref,
  rowHeight,
  dense = false,
  onExcel,
  bare = false,
  quickFilter,
  onApi,
}: {
  rows: T[];
  columns: ColDef<T>[];
  /** Pixels (or a CSS length such as 'calc(100dvh - 20rem)'); 'auto' grows with the rows. */
  height?: number | string | 'auto';
  totals?: Partial<T>[];
  /** Totals of exactly what is shown (search and column filters applied). */
  totalsOf?: (rows: T[]) => Partial<T>[];
  /** Rows kept on top whatever the sort (e.g. what is still to count). */
  pinnedTop?: Partial<T>[];
  fileName?: string;
  rowId?: (row: T) => string;
  rowClass?: (p: RowClassParams<T>) => string | undefined;
  search?: boolean;
  toolbar?: React.ReactNode;
  /** Passed to cell components (e.g. what the viewer may change). */
  context?: unknown;
  /** Where a click anywhere on a row leads (links and buttons in it keep their own). */
  rowHref?: (row: T) => string | (() => void) | null;
  /** Taller rows for cells written on two lines; headers wrap onto two lines. */
  rowHeight?: number;
  /** Thin one-line rows for long lists. */
  dense?: boolean;
  /** "⬇ Excel" of exactly what is shown (search, filters and sort applied). */
  onExcel?: (rows: T[]) => void;
  /** No toolbar row: the page draws its own (search text and API come in/out below). */
  bare?: boolean;
  quickFilter?: string;
  onApi?: (api: GridApi<T>) => void;
}) {
  const router = useRouter();
  const grid = useRef<AgGridReact<T>>(null);
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(rows.length);
  const [sums, setSums] = useState(() => totalsOf?.(rows));
  const defaultColDef = useMemo<ColDef<T>>(
    () => ({
      sortable: true,
      filter: true,
      resizable: true,
      minWidth: 70,
      floatingFilter: false,
      suppressHeaderMenuButton: false,
      ...(rowHeight ? { wrapHeaderText: true, autoHeaderHeight: true } : {}),
    }),
    [rowHeight],
  );
  // Long Georgian headers get cut: the full name shows on hover. Cells drawn
  // by a component are centred vertically like text cells.
  // Text columns (no own filter, not numbers): a filter listing the values
  // the column holds, and a long value shown whole on hover after a second.
  const cols = useMemo(
    () =>
      columns.map((c) => {
        const text = (c.filter === undefined || c.filter === true) && c.type !== 'numericColumn';
        return {
          headerTooltip: c.headerName || undefined,
          ...(c.cellRenderer && !c.cellStyle
            ? { cellStyle: { display: 'flex', alignItems: 'center' } }
            : {}),
          ...(text
            ? {
                filter: ValuesFilter,
                tooltipValueGetter: (p: { valueFormatted?: string | null; value?: unknown }) => {
                  const v = String(p.valueFormatted ?? p.value ?? '');
                  return v.length > 18 ? v : undefined;
                },
              }
            : {}),
          ...c,
          ...(text ? { filter: ValuesFilter } : {}),
        } as ColDef<T>;
      }),
    [columns],
  );
  const [filtered, setFiltered] = useState(false);
  return (
    <div className="grid gap-2">
      {!bare && (search || toolbar || filtered) && (
        <div className="flex flex-wrap items-center gap-2">
          {search && (
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="ძებნა ცხრილში…"
              className="min-w-0 flex-1 rounded-full border border-rule bg-paper px-4 py-2 text-sm focus:border-accent focus:outline-none sm:max-w-xs"
            />
          )}
          <span className="text-xs text-ink-faint tabular-nums">
            {shown === rows.length ? `${rows.length} ჩანაწერი` : `${shown} / ${rows.length}`}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {(filtered || q) && (
              <button
                type="button"
                onClick={() => {
                  setQ('');
                  grid.current?.api.setFilterModel(null);
                }}
                className="rounded-full border border-[#d64545]/40 px-3 py-1.5 text-xs font-medium text-[#d64545] hover:bg-[#d64545]/5"
              >
                ✕ ფილტრების მოხსნა
              </button>
            )}
            {toolbar}
            {onExcel && (
              <button
                type="button"
                onClick={() => {
                  const out: T[] = [];
                  grid.current?.api.forEachNodeAfterFilterAndSort((n) => {
                    if (n.data) out.push(n.data);
                  });
                  onExcel(out);
                }}
                className="rounded-full bg-[#1f7a4d] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#155c39]"
              >
                ⬇ Excel ({shown})
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                grid.current?.api.exportDataAsCsv({
                  fileName: `${fileName}.csv`,
                  skipPinnedBottom: false,
                  // Only columns that hold data: buttons (edit, delete) stay out of the file.
                  columnKeys: grid.current.api.getAllDisplayedColumns().filter((c) => {
                    const d = c.getColDef();
                    return d.field != null || d.valueGetter != null;
                  }),
                })
              }
              className="rounded-full border border-rule-strong px-3 py-1.5 text-xs font-medium hover:bg-ink/5"
            >
              ⬇ CSV
            </button>
          </div>
        </div>
      )}
      <div style={height === 'auto' ? undefined : { height }}>
        <AgGridReact<T>
          ref={grid}
          theme={dense ? thin : theme}
          rowHeight={rowHeight}
          rowData={rows}
          columnDefs={cols}
          defaultColDef={defaultColDef}
          localeText={KA}
          quickFilterText={bare ? quickFilter : q}
          // Columns stay where they are: no dragging them around by mistake.
          suppressMovableColumns
          suppressDragLeaveHidesColumns
          onGridReady={(e) => onApi?.(e.api)}
          pinnedBottomRowData={(totalsOf ? sums : totals) as T[] | undefined}
          pinnedTopRowData={pinnedTop as T[] | undefined}
          domLayout={height === 'auto' ? 'autoHeight' : 'normal'}
          getRowId={rowId ? (p: GetRowIdParams<T>) => rowId(p.data) : undefined}
          // Rows that open on a click have no cell frame to show.
          suppressCellFocus={!!rowHref}
          getRowClass={(p) =>
            [rowClass?.(p), rowHref && p.data && rowHref(p.data) ? 'cursor-pointer' : undefined]
              .filter(Boolean)
              .join(' ') || undefined
          }
          onRowClicked={(e) => {
            const to = rowHref && e.data ? rowHref(e.data) : null;
            if (!to) return;
            const t = e.event?.target as HTMLElement | null;
            // A link, button or field in the row does its own thing; selected text is copied.
            if (t?.closest('a, button, input, select, label')) return;
            if (window.getSelection()?.toString()) return;
            const ev = e.event as MouseEvent | null;
            if (typeof to === 'function') to();
            else if (ev && (ev.metaKey || ev.ctrlKey)) window.open(to, '_blank');
            else router.push(to);
          }}
          animateRows={false}
          enableCellTextSelection
          ensureDomOrder
          context={context}
          onModelUpdated={(e) => {
            setShown(e.api.getDisplayedRowCount());
            if (!totalsOf) return;
            const out: T[] = [];
            e.api.forEachNodeAfterFilter((n) => {
              if (n.data) out.push(n.data);
            });
            const next = totalsOf(out);
            // The same figures again (a sort): the row stays as it is.
            setSums((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
          }}
          onFilterChanged={(e) => setFiltered(e.api.isAnyFilterPresent())}
          tooltipShowDelay={1000}
        />
      </div>
    </div>
  );
}
