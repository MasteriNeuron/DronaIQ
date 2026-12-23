"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  buildCsv,
  describeHostelError,
  downloadCsv,
  formatDate,
  hasHostelCap,
  hostelApi,
  type HostelDetail,
  type HostelKind,
  type HostelRecord,
  type HostelStatus,
  type HostelStructure,
  isValidUuid,
  type MessRosterResponse,
  type RoomTypeRecord,
  type StaffRecord,
  type StaffRole,
  todayIsoDate,
} from "../_lib/api";
import {
  EmptyState,
  FeedbackBanner,
  HostelPicker,
  KpiTile,
  LoadingBlock,
  Modal,
  OccupancyBar,
  PageHero,
  StatusBadge,
} from "../_components/HostelUI";

type TabKey = "rooms" | "buildings" | "room_types" | "staff" | "mess_roster";

export function StructureConsole() {
  const [hostels, setHostels] = useState<HostelRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [detail, setDetail] = useState<HostelDetail | null>(null);
  const [structure, setStructure] = useState<HostelStructure | null>(null);
  const [roomTypes, setRoomTypes] = useState<RoomTypeRecord[]>([]);
  const [staff, setStaff] = useState<StaffRecord[]>([]);
  const [messRoster, setMessRoster] = useState<MessRosterResponse | null>(null);
  const [rosterDate, setRosterDate] = useState<string>(todayIsoDate());
  const [tab, setTab] = useState<TabKey>("rooms");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Modals
  const [createHostelOpen, setCreateHostelOpen] = useState(false);
  const [editHostelOpen, setEditHostelOpen] = useState(false);
  const [buildingModalOpen, setBuildingModalOpen] = useState(false);
  const [roomTypeModalOpen, setRoomTypeModalOpen] = useState(false);
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [staffModalOpen, setStaffModalOpen] = useState(false);

  // Forms
  const [hCode, setHCode] = useState("");
  const [hName, setHName] = useState("");
  const [hKind, setHKind] = useState<HostelKind>("boys");
  const [hCampus, setHCampus] = useState("");
  const [hGrace, setHGrace] = useState("60");
  const [hMissing, setHMissing] = useState("6");

  const [eName, setEName] = useState("");
  const [eStatus, setEStatus] = useState<HostelStatus>("active");
  const [eGrace, setEGrace] = useState("60");
  const [eMissing, setEMissing] = useState("6");

  const [bCode, setBCode] = useState("");
  const [bName, setBName] = useState("");
  const [bFloors, setBFloors] = useState("2");
  const [bStatus, setBStatus] = useState<"active" | "closed">("active");

  const [rtCode, setRtCode] = useState("");
  const [rtName, setRtName] = useState("");
  const [rtCap, setRtCap] = useState("2");
  const [rtFacilities, setRtFacilities] = useState("");
  const [rtFeeId, setRtFeeId] = useState("");
  const [rtStatus, setRtStatus] = useState<"active" | "retired">("active");

  const [rBuildingId, setRBuildingId] = useState("");
  const [rTypeId, setRTypeId] = useState("");
  const [rNo, setRNo] = useState("");
  const [rFloor, setRFloor] = useState("0");
  const [rGender, setRGender] = useState<"" | "male" | "female">("");
  const [rClasses, setRClasses] = useState("");
  const [rFacilities, setRFacilities] = useState("");
  const [rFacLoc, setRFacLoc] = useState("");
  const [rStatus, setRStatus] = useState<"active" | "maintenance" | "closed">("active");

  const [sUserId, setSUserId] = useState("");
  const [sRole, setSRole] = useState<StaffRole>("warden");
  const [sCanDecide, setSCanDecide] = useState(false);
  const [sValidTo, setSValidTo] = useState("");

  const selectedHostel = useMemo(
    () => hostels.find((h) => h.id === selectedId) ?? null,
    [hostels, selectedId],
  );
  const canManage = hasHostelCap(selectedHostel, "manage");

  const loadBase = useCallback(async (preferId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const [hList, rtList] = await Promise.all([
        hostelApi.listHostels(),
        hostelApi.listRoomTypes(),
      ]);
      setHostels(hList);
      setRoomTypes(rtList);
      const first = hList[0];
      const nextId =
        preferId && hList.some((h) => h.id === preferId)
          ? preferId
          : first
            ? first.id
            : "";
      setSelectedId(nextId);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSelected = useCallback(
    async (hostelId: string, onDate: string) => {
      if (!hostelId) {
        setDetail(null);
        setStructure(null);
        setStaff([]);
        setMessRoster(null);
        return;
      }
      setError(null);
      try {
        const [d, s, st, roster] = await Promise.all([
          hostelApi.getHostel(hostelId),
          hostelApi.getStructure(hostelId),
          hostelApi.listStaff(hostelId),
          hostelApi.messRoster(hostelId, onDate),
        ]);
        setDetail(d);
        setStructure(s);
        setStaff(st);
        setMessRoster(roster);
      } catch (err) {
        setError(describeHostelError(err));
      }
    },
    [],
  );

  useEffect(() => {
    const id = window.setTimeout(() => {
      const param = new URLSearchParams(window.location.search).get("hostel") ?? undefined;
      void loadBase(param);
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadBase]);

  useEffect(() => {
    if (!selectedId) return;
    const id = window.setTimeout(() => {
      void loadSelected(selectedId, rosterDate);
    }, 0);
    return () => window.clearTimeout(id);
  }, [selectedId, rosterDate, loadSelected]);

  const openEditHostel = () => {
    if (!detail) return;
    setEName(detail.name);
    setEStatus(detail.status);
    setEGrace(String(detail.settings?.overdue_grace_minutes ?? 60));
    setEMissing(String(detail.settings?.missing_after_hours ?? 6));
    setEditHostelOpen(true);
  };

  const handleCreateHostel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hCampus.trim() && !isValidUuid(hCampus)) {
      setError("Campus ID must be a valid UUID or left blank.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await hostelApi.createHostel({
        code: hCode.trim(),
        name: hName.trim(),
        kind: hKind,
        campus_id: hCampus.trim() ? hCampus.trim() : null,
        settings: {
          overdue_grace_minutes: Number(hGrace) || 60,
          missing_after_hours: Number(hMissing) || 6,
        },
      });
      setCreateHostelOpen(false);
      setHCode("");
      setHName("");
      setHCampus("");
      setNotice(`Hostel "${created.name}" created.`);
      await loadBase(created.id);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateHostel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      await hostelApi.updateHostel(detail.id, {
        name: eName.trim(),
        status: eStatus,
        settings: {
          overdue_grace_minutes: Number(eGrace) || 60,
          missing_after_hours: Number(eMissing) || 6,
        },
        expected_version: detail.version,
      });
      setEditHostelOpen(false);
      setNotice("Hostel settings saved (optimistic version verified).");
      await loadBase(detail.id);
      await loadSelected(detail.id, rosterDate);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBuilding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    try {
      await hostelApi.saveBuilding(selectedId, {
        code: bCode.trim(),
        name: bName.trim(),
        floors: Number(bFloors) || 1,
        status: bStatus,
      });
      setBuildingModalOpen(false);
      setBCode("");
      setBName("");
      setNotice("Building saved.");
      await loadSelected(selectedId, rosterDate);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRoomType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rtFeeId.trim() && !isValidUuid(rtFeeId)) {
      setError("M11 Fee Structure ID must be a valid UUID or left blank.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const facilities = rtFacilities
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
      await hostelApi.saveRoomType({
        code: rtCode.trim(),
        name: rtName.trim(),
        bed_capacity: Number(rtCap) || 1,
        facilities,
        fee_structure_id: rtFeeId.trim() ? rtFeeId.trim() : null,
        status: rtStatus,
      });
      setRoomTypeModalOpen(false);
      setRtCode("");
      setRtName("");
      setRtFacilities("");
      setRtFeeId("");
      setNotice("Room type saved.");
      await loadBase(selectedId);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    if (rFacLoc.trim() && !isValidUuid(rFacLoc)) {
      setError("M23 Facilities Location ID must be a valid UUID or left blank.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.saveRoom(selectedId, {
        building_id: rBuildingId,
        room_type_id: rTypeId,
        room_no: rNo.trim(),
        floor_no: Number(rFloor) || 0,
        gender: rGender || null,
        class_labels: rClasses
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        facilities: rFacilities
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        status: rStatus,
        fac_location_id: rFacLoc.trim() ? rFacLoc.trim() : null,
      });
      setRoomModalOpen(false);
      setRNo("");
      setRClasses("");
      setRFacilities("");
      setRFacLoc("");
      setNotice("Room saved.");
      await loadSelected(selectedId, rosterDate);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateBeds = async (roomId: string, capacity: number) => {
    setBusy(true);
    setError(null);
    try {
      const res = await hostelApi.generateBeds(roomId, capacity);
      setNotice(`Room now has ${res.beds} bed(s) configured.`);
      await loadSelected(selectedId, rosterDate);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBed = async (bedId: string, current: "active" | "out_of_service") => {
    const next = current === "active" ? "out_of_service" : "active";
    setBusy(true);
    setError(null);
    try {
      await hostelApi.setBedStatus(bedId, next);
      setNotice(`Bed marked ${next.replace("_", " ")}.`);
      await loadSelected(selectedId, rosterDate);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAssignStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    if (!isValidUuid(sUserId)) {
      setError("Staff User ID must be a valid UUID.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await hostelApi.assignStaff(selectedId, {
        user_id: sUserId.trim(),
        role: sRole,
        can_decide: sRole === "assistant_warden" ? sCanDecide : false,
        valid_to: sValidTo.trim() ? sValidTo.trim() : null,
      });
      setStaffModalOpen(false);
      setSUserId("");
      setSValidTo("");
      setNotice("Hostel staff duty assigned.");
      await loadSelected(selectedId, rosterDate);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleEndStaff = async (staffId: string) => {
    setBusy(true);
    setError(null);
    try {
      await hostelApi.endStaff(staffId);
      setNotice("Staff duty ended.");
      await loadSelected(selectedId, rosterDate);
    } catch (err) {
      setError(describeHostelError(err));
    } finally {
      setBusy(false);
    }
  };

  const exportRosterCsv = () => {
    if (!messRoster) return;
    const csv = buildCsv(
      ["Student Name", "Class", "Room", "Meal Status", "Roster Date"],
      messRoster.boarders.map((b) => [
        b.student_name,
        b.class_label ?? "",
        b.room_no,
        b.away ? "Away on Leave" : "In Hostel",
        messRoster.on,
      ]),
    );
    downloadCsv(`mess-roster-${selectedHostel?.code ?? "hostel"}-${messRoster.on}.csv`, csv);
  };

  const buildingMap = useMemo(() => {
    const m: Record<string, string> = {};
    for (const b of detail?.buildings ?? []) {
      m[b.id] = `${b.code} (${b.name})`;
    }
    return m;
  }, [detail]);

  return (
    <main className="hst-page">
      <PageHero
        eyebrow="Structure · Capacity · Duty Roster"
        title="Hostels, Buildings, Rooms, Beds & Staff"
        subtitle="Configure physical hostel capacity, M11 fee-linked room types, room/bed availability, staff duties, and the privacy-safe M32 mess roster."
        actions={
          <>
            <button
              type="button"
              className="hst-btn hst-btn-gold"
              onClick={() => setCreateHostelOpen(true)}
            >
              + New Hostel
            </button>
            {detail && canManage ? (
              <button type="button" className="hst-btn hst-btn-hero" onClick={openEditHostel}>
                Edit Hostel (v{detail.version})
              </button>
            ) : null}
          </>
        }
      />

      {error ? (
        <FeedbackBanner tone="danger" message={error} onDismiss={() => setError(null)} />
      ) : null}
      {notice ? (
        <FeedbackBanner tone="ok" message={notice} onDismiss={() => setNotice(null)} />
      ) : null}

      <section className="hst-toolbar">
        <div className="hst-toolbar-group">
          <HostelPicker hostels={hostels} value={selectedId} onChange={setSelectedId} />
          {selectedHostel ? (
            <>
              <StatusBadge value={selectedHostel.kind} />
              <StatusBadge value={selectedHostel.status} />
              <span className="hst-hint">
                Your access: {(selectedHostel.my_access ?? ["view"]).join(", ")}
              </span>
            </>
          ) : null}
        </div>
        <div className="hst-tabs" role="tablist" aria-label="Structure sections">
          {(
            [
              ["rooms", "Rooms & Beds"],
              ["buildings", "Buildings"],
              ["room_types", "Room Types"],
              ["staff", "Hostel Staff"],
              ["mess_roster", "M32 Mess Roster"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              className="hst-tab"
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {loading ? (
        <LoadingBlock />
      ) : !detail ? (
        <EmptyState
          title="No hostels available"
          detail="Create your first hostel to configure buildings, rooms, beds, and staff assignments."
          action={
            <button
              type="button"
              className="hst-btn hst-btn-primary"
              onClick={() => setCreateHostelOpen(true)}
            >
              Create Hostel
            </button>
          }
        />
      ) : (
        <>
          <section className="hst-kpi-grid">
            <KpiTile
              label="Total Active Beds"
              value={structure?.occupancy.beds_total ?? 0}
              sub={`${structure?.rooms.length ?? 0} room(s) · ${detail.buildings.length} building(s)`}
            />
            <KpiTile
              label="Occupied"
              value={structure?.occupancy.occupied ?? 0}
              sub={`${structure?.occupancy.reserved ?? 0} offered/accepted`}
              tone="gold"
            />
            <KpiTile
              label="Vacant"
              value={structure?.occupancy.vacant ?? 0}
              sub={`${structure?.occupancy.waitlisted ?? 0} waitlisted`}
              tone="ok"
            />
            <KpiTile
              label="Overdue / Missing Policy"
              value={`${detail.settings?.overdue_grace_minutes ?? 60}m / ${detail.settings?.missing_after_hours ?? 6}h`}
              sub="Grace before overdue · hours before missing"
            />
          </section>

          {structure ? (
            <div className="hst-card">
              <div className="hst-card-body">
                <OccupancyBar occupancy={structure.occupancy} />
              </div>
            </div>
          ) : null}

          {tab === "rooms" ? (
            <section className="hst-card">
              <div className="hst-card-head">
                <div>
                  <h2 className="hst-card-title">
                    Rooms &amp; Bed Map ({structure?.rooms.length ?? 0})
                  </h2>
                  <p className="hst-card-sub">
                    Generate beds up to room type capacity or mark individual beds out of service.
                  </p>
                </div>
                {canManage ? (
                  <button
                    type="button"
                    className="hst-btn hst-btn-primary hst-btn-sm"
                    onClick={() => {
                      const firstB = detail.buildings[0];
                      const firstRt = roomTypes.find((r) => r.status === "active");
                      setRBuildingId(firstB ? firstB.id : "");
                      setRTypeId(firstRt ? firstRt.id : "");
                      setRoomModalOpen(true);
                    }}
                  >
                    + Add Room
                  </button>
                ) : null}
              </div>
              <div className="hst-card-body">
                {!structure || structure.rooms.length === 0 ? (
                  <EmptyState
                    title="No rooms configured yet"
                    detail="Add a building and room type first, then create rooms and generate beds."
                  />
                ) : (
                  <div className="hst-room-grid">
                    {structure.rooms.map((room) => (
                      <div key={room.id} className="hst-room-card">
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "flex-start",
                            gap: 8,
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 700, color: "var(--hst-navy)" }}>
                              Room {room.room_no}
                            </div>
                            <div className="hst-hint">
                              {buildingMap[room.building_id] ?? "Building"} · Floor {room.floor_no} ·{" "}
                              {room.room_type} (cap {room.bed_capacity})
                            </div>
                          </div>
                          <StatusBadge value={room.status} />
                        </div>

                        {room.class_labels.length > 0 || room.gender ? (
                          <div className="hst-hint">
                            {room.gender ? `Gender: ${room.gender} · ` : ""}
                            {room.class_labels.length > 0
                              ? `Classes: ${room.class_labels.join(", ")}`
                              : ""}
                          </div>
                        ) : null}

                        <div className="hst-bed-list">
                          {room.beds.length === 0 ? (
                            <div className="hst-hint">No beds generated yet.</div>
                          ) : (
                            room.beds.map((bed) => {
                              const state =
                                bed.status === "out_of_service"
                                  ? "out_of_service"
                                  : bed.allocation?.status === "checked_in"
                                    ? "occupied"
                                    : bed.allocation
                                      ? "reserved"
                                      : "vacant";
                              return (
                                <div key={bed.id} className="hst-bed-pill" data-state={state}>
                                  <div>
                                    <strong>{bed.bed_no}</strong>{" "}
                                    {bed.allocation ? (
                                      <span>
                                        · {bed.allocation.student_name}
                                        {bed.allocation.class_label
                                          ? ` (${bed.allocation.class_label})`
                                          : ""}
                                      </span>
                                    ) : (
                                      <span className="hst-hint">
                                        ·{" "}
                                        {bed.status === "out_of_service"
                                          ? "Out of service"
                                          : "Vacant"}
                                      </span>
                                    )}
                                  </div>
                                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                    {bed.allocation ? (
                                      <StatusBadge value={bed.allocation.status} />
                                    ) : canManage ? (
                                      <button
                                        type="button"
                                        className="hst-btn hst-btn-ghost hst-btn-sm"
                                        disabled={busy}
                                        onClick={() => void handleToggleBed(bed.id, bed.status)}
                                      >
                                        {bed.status === "active" ? "Disable" : "Activate"}
                                      </button>
                                    ) : null}
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>

                        {canManage && room.beds.length < room.bed_capacity ? (
                          <button
                            type="button"
                            className="hst-btn hst-btn-ghost hst-btn-sm"
                            disabled={busy}
                            onClick={() => void handleGenerateBeds(room.id, room.bed_capacity)}
                          >
                            Generate Beds (up to {room.bed_capacity})
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          ) : null}

          {tab === "buildings" ? (
            <section className="hst-card">
              <div className="hst-card-head">
                <div>
                  <h2 className="hst-card-title">Buildings ({detail.buildings.length})</h2>
                  <p className="hst-card-sub">
                    Buildings with live allocations cannot be closed.
                  </p>
                </div>
                {canManage ? (
                  <button
                    type="button"
                    className="hst-btn hst-btn-primary hst-btn-sm"
                    onClick={() => setBuildingModalOpen(true)}
                  >
                    + Save Building
                  </button>
                ) : null}
              </div>
              {detail.buildings.length === 0 ? (
                <EmptyState
                  title="No buildings yet"
                  detail="Add a building block before creating rooms."
                />
              ) : (
                <div className="hst-table-wrap">
                  <table className="hst-table">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Name</th>
                        <th>Floors</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.buildings.map((b) => (
                        <tr key={b.id}>
                          <td className="hst-mono">{b.code}</td>
                          <td>{b.name}</td>
                          <td className="hst-num">{b.floors}</td>
                          <td>
                            <StatusBadge value={b.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}

          {tab === "room_types" ? (
            <section className="hst-card">
              <div className="hst-card-head">
                <div>
                  <h2 className="hst-card-title">
                    School Room Types ({roomTypes.length})
                  </h2>
                  <p className="hst-card-sub">
                    Each room type defines bed capacity and optional M11 fee structure linkage.
                  </p>
                </div>
                {canManage ? (
                  <button
                    type="button"
                    className="hst-btn hst-btn-primary hst-btn-sm"
                    onClick={() => setRoomTypeModalOpen(true)}
                  >
                    + Save Room Type
                  </button>
                ) : null}
              </div>
              {roomTypes.length === 0 ? (
                <EmptyState
                  title="No room types defined"
                  detail="Define room types (e.g. double_ac, dorm_4) and link optional M11 fee structures."
                />
              ) : (
                <div className="hst-table-wrap">
                  <table className="hst-table">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Name</th>
                        <th>Bed Capacity</th>
                        <th>Facilities</th>
                        <th>M11 Fee Structure</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {roomTypes.map((rt) => (
                        <tr key={rt.id}>
                          <td className="hst-mono">{rt.code}</td>
                          <td>{rt.name}</td>
                          <td className="hst-num">{rt.bed_capacity}</td>
                          <td>{rt.facilities.length > 0 ? rt.facilities.join(", ") : "—"}</td>
                          <td className="hst-mono">
                            {rt.fee_structure_id ? rt.fee_structure_id.slice(0, 8) + "…" : "None"}
                          </td>
                          <td>
                            <StatusBadge value={rt.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}

          {tab === "staff" ? (
            <section className="hst-card">
              <div className="hst-card-head">
                <div>
                  <h2 className="hst-card-title">Hostel Staff Assignments ({staff.length})</h2>
                  <p className="hst-card-sub">
                    Wardens decide; assistant wardens decide only with delegation; matrons &amp; security operate; security cannot access restricted incidents.
                  </p>
                </div>
                {canManage ? (
                  <button
                    type="button"
                    className="hst-btn hst-btn-primary hst-btn-sm"
                    onClick={() => setStaffModalOpen(true)}
                  >
                    + Assign Staff
                  </button>
                ) : null}
              </div>
              {staff.length === 0 ? (
                <EmptyState
                  title="No staff assigned"
                  detail="Assign active school staff members scoped to this hostel's campus."
                />
              ) : (
                <div className="hst-table-wrap">
                  <table className="hst-table">
                    <thead>
                      <tr>
                        <th>User ID</th>
                        <th>Role</th>
                        <th>Can Decide</th>
                        <th>Valid Window</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {staff.map((st) => (
                        <tr key={st.id}>
                          <td className="hst-mono">{st.user_id}</td>
                          <td>
                            <StatusBadge value={st.role} />
                          </td>
                          <td>{st.role === "warden" || st.can_decide ? "Yes" : "No"}</td>
                          <td className="hst-num">
                            {formatDate(st.valid_from)} → {formatDate(st.valid_to)}
                          </td>
                          <td>
                            <StatusBadge value={st.status ?? "active"} />
                          </td>
                          <td>
                            {canManage && st.status !== "ended" ? (
                              <button
                                type="button"
                                className="hst-btn hst-btn-danger hst-btn-sm"
                                disabled={busy}
                                onClick={() => void handleEndStaff(st.id)}
                              >
                                End Duty
                              </button>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}

          {tab === "mess_roster" ? (
            <section className="hst-card">
              <div className="hst-card-head">
                <div>
                  <h2 className="hst-card-title">
                    M32 Mess Handover Roster ({messRoster?.boarders.length ?? 0})
                  </h2>
                  <p className="hst-card-sub">
                    Privacy-safe dining count: student name, class, room, and away status only. No medical, dietary, or disciplinary records are exposed here (owned by M22).
                  </p>
                </div>
                <div className="hst-toolbar-group">
                  <input
                    type="date"
                    aria-label="Mess roster date"
                    className="hst-input"
                    style={{ width: "auto" }}
                    value={rosterDate}
                    onChange={(e) => setRosterDate(e.target.value)}
                  />
                  <button
                    type="button"
                    className="hst-btn hst-btn-ghost hst-btn-sm"
                    onClick={exportRosterCsv}
                    disabled={!messRoster || messRoster.boarders.length === 0}
                  >
                    Export CSV
                  </button>
                  <button
                    type="button"
                    className="hst-btn hst-btn-ghost hst-btn-sm"
                    onClick={() => window.print()}
                  >
                    Print
                  </button>
                </div>
              </div>
              {!messRoster || messRoster.boarders.length === 0 ? (
                <EmptyState
                  title="No checked-in boarders for this date"
                  detail="Boarders appear automatically once checked in with an active allocation."
                />
              ) : (
                <div className="hst-table-wrap">
                  <table className="hst-table">
                    <thead>
                      <tr>
                        <th>Room</th>
                        <th>Boarder</th>
                        <th>Class</th>
                        <th>Meal Attendance Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {messRoster.boarders.map((b) => (
                        <tr key={b.student_id}>
                          <td className="hst-mono">{b.room_no}</td>
                          <td style={{ fontWeight: 600 }}>{b.student_name}</td>
                          <td>{b.class_label ?? "—"}</td>
                          <td>
                            <StatusBadge
                              value={b.away ? "on_leave" : "present"}
                              label={b.away ? "Away on Leave" : "In Hostel (Dining)"}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}
        </>
      )}

      {/* Create Hostel Modal */}
      <Modal
        open={createHostelOpen}
        title="Create New Hostel"
        onClose={() => setCreateHostelOpen(false)}
      >
        <form onSubmit={(e) => void handleCreateHostel(e)} className="hst-form-grid">
          <div className="hst-field">
            <label className="hst-label" htmlFor="new-h-code">
              Hostel Code *
            </label>
            <input
              id="new-h-code"
              className="hst-input"
              required
              placeholder="e.g. BH-01"
              value={hCode}
              onChange={(e) => setHCode(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="new-h-kind">
              Hostel Type *
            </label>
            <select
              id="new-h-kind"
              className="hst-select"
              value={hKind}
              onChange={(e) => setHKind(e.target.value as HostelKind)}
            >
              <option value="boys">Boys</option>
              <option value="girls">Girls</option>
              <option value="mixed">Mixed</option>
            </select>
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="new-h-name">
              Hostel Name *
            </label>
            <input
              id="new-h-name"
              className="hst-input"
              required
              placeholder="e.g. Aravalli Senior Boys Hostel"
              value={hName}
              onChange={(e) => setHName(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="new-h-campus">
              Campus ID (optional UUID)
            </label>
            <input
              id="new-h-campus"
              className="hst-input hst-mono"
              placeholder="Leave blank for school-wide"
              value={hCampus}
              onChange={(e) => setHCampus(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="new-h-grace">
              Overdue Grace (minutes)
            </label>
            <input
              id="new-h-grace"
              type="number"
              min={0}
              max={720}
              className="hst-input"
              value={hGrace}
              onChange={(e) => setHGrace(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="new-h-missing">
              Missing Escalation (hours)
            </label>
            <input
              id="new-h-missing"
              type="number"
              min={1}
              max={72}
              className="hst-input"
              value={hMissing}
              onChange={(e) => setHMissing(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setCreateHostelOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              {busy ? "Creating..." : "Create Hostel"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Hostel Modal */}
      <Modal
        open={editHostelOpen}
        title={`Edit Hostel (${detail?.code ?? ""})`}
        onClose={() => setEditHostelOpen(false)}
      >
        <form onSubmit={(e) => void handleUpdateHostel(e)} className="hst-form-grid">
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="edit-h-name">
              Hostel Name *
            </label>
            <input
              id="edit-h-name"
              className="hst-input"
              required
              value={eName}
              onChange={(e) => setEName(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="edit-h-status">
              Status
            </label>
            <select
              id="edit-h-status"
              className="hst-select"
              value={eStatus}
              onChange={(e) => setEStatus(e.target.value as HostelStatus)}
            >
              <option value="active">Active</option>
              <option value="closed">Closed</option>
            </select>
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="edit-h-grace">
              Overdue Grace (minutes)
            </label>
            <input
              id="edit-h-grace"
              type="number"
              min={0}
              max={720}
              className="hst-input"
              value={eGrace}
              onChange={(e) => setEGrace(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="edit-h-missing">
              Missing Escalation (hours)
            </label>
            <input
              id="edit-h-missing"
              type="number"
              min={1}
              max={72}
              className="hst-input"
              value={eMissing}
              onChange={(e) => setEMissing(e.target.value)}
            />
          </div>
          <div className="hst-form-full hst-hint">
            Uses optimistic concurrency check (expected_version = {detail?.version ?? 1}).
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setEditHostelOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              {busy ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Building Modal */}
      <Modal
        open={buildingModalOpen}
        title="Save Building"
        onClose={() => setBuildingModalOpen(false)}
      >
        <form onSubmit={(e) => void handleSaveBuilding(e)} className="hst-form-grid">
          <div className="hst-field">
            <label className="hst-label" htmlFor="b-code">
              Code *
            </label>
            <input
              id="b-code"
              className="hst-input"
              required
              placeholder="e.g. BLK-A"
              value={bCode}
              onChange={(e) => setBCode(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="b-floors">
              Floors
            </label>
            <input
              id="b-floors"
              type="number"
              min={1}
              max={30}
              className="hst-input"
              value={bFloors}
              onChange={(e) => setBFloors(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="b-name">
              Building Name *
            </label>
            <input
              id="b-name"
              className="hst-input"
              required
              placeholder="e.g. North Wing"
              value={bName}
              onChange={(e) => setBName(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="b-status">
              Status
            </label>
            <select
              id="b-status"
              className="hst-select"
              value={bStatus}
              onChange={(e) => setBStatus(e.target.value as "active" | "closed")}
            >
              <option value="active">Active</option>
              <option value="closed">Closed</option>
            </select>
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setBuildingModalOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              Save Building
            </button>
          </div>
        </form>
      </Modal>

      {/* Room Type Modal */}
      <Modal
        open={roomTypeModalOpen}
        title="Save Room Type"
        onClose={() => setRoomTypeModalOpen(false)}
      >
        <form onSubmit={(e) => void handleSaveRoomType(e)} className="hst-form-grid">
          <div className="hst-field">
            <label className="hst-label" htmlFor="rt-code">
              Code (lowercase_snake) *
            </label>
            <input
              id="rt-code"
              className="hst-input hst-mono"
              required
              placeholder="double_ac"
              value={rtCode}
              onChange={(e) => setRtCode(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="rt-cap">
              Bed Capacity (1–20) *
            </label>
            <input
              id="rt-cap"
              type="number"
              min={1}
              max={20}
              className="hst-input"
              required
              value={rtCap}
              onChange={(e) => setRtCap(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="rt-name">
              Display Name *
            </label>
            <input
              id="rt-name"
              className="hst-input"
              required
              placeholder="Double Occupancy (AC)"
              value={rtName}
              onChange={(e) => setRtName(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="rt-fac">
              Facilities (comma-separated)
            </label>
            <input
              id="rt-fac"
              className="hst-input"
              placeholder="AC, Attached Bath, Study Desk"
              value={rtFacilities}
              onChange={(e) => setRtFacilities(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="rt-fee">
              M11 Fee Structure UUID (optional)
            </label>
            <input
              id="rt-fee"
              className="hst-input hst-mono"
              placeholder="Optional M11 fee structure ID"
              value={rtFeeId}
              onChange={(e) => setRtFeeId(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="rt-status">
              Status
            </label>
            <select
              id="rt-status"
              className="hst-select"
              value={rtStatus}
              onChange={(e) => setRtStatus(e.target.value as "active" | "retired")}
            >
              <option value="active">Active</option>
              <option value="retired">Retired</option>
            </select>
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setRoomTypeModalOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              Save Room Type
            </button>
          </div>
        </form>
      </Modal>

      {/* Room Modal */}
      <Modal open={roomModalOpen} title="Add Room" onClose={() => setRoomModalOpen(false)}>
        <form onSubmit={(e) => void handleSaveRoom(e)} className="hst-form-grid">
          <div className="hst-field">
            <label className="hst-label" htmlFor="r-bldg">
              Building *
            </label>
            <select
              id="r-bldg"
              className="hst-select"
              required
              value={rBuildingId}
              onChange={(e) => setRBuildingId(e.target.value)}
            >
              <option value="">Select building</option>
              {(detail?.buildings ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="r-type">
              Room Type *
            </label>
            <select
              id="r-type"
              className="hst-select"
              required
              value={rTypeId}
              onChange={(e) => setRTypeId(e.target.value)}
            >
              <option value="">Select room type</option>
              {roomTypes
                .filter((rt) => rt.status === "active")
                .map((rt) => (
                  <option key={rt.id} value={rt.id}>
                    {rt.name} ({rt.bed_capacity} beds)
                  </option>
                ))}
            </select>
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="r-no">
              Room No *
            </label>
            <input
              id="r-no"
              className="hst-input"
              required
              placeholder="e.g. A-101"
              value={rNo}
              onChange={(e) => setRNo(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="r-floor">
              Floor No
            </label>
            <input
              id="r-floor"
              type="number"
              min={0}
              max={30}
              className="hst-input"
              value={rFloor}
              onChange={(e) => setRFloor(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="r-gender">
              Gender Rule (optional)
            </label>
            <select
              id="r-gender"
              className="hst-select"
              value={rGender}
              onChange={(e) => setRGender(e.target.value as "" | "male" | "female")}
            >
              <option value="">Inherit from hostel</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="r-status">
              Status
            </label>
            <select
              id="r-status"
              className="hst-select"
              value={rStatus}
              onChange={(e) => setRStatus(e.target.value as "active" | "maintenance" | "closed")}
            >
              <option value="active">Active</option>
              <option value="maintenance">Maintenance</option>
              <option value="closed">Closed</option>
            </select>
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="r-classes">
              Allowed Classes (comma-separated, optional)
            </label>
            <input
              id="r-classes"
              className="hst-input"
              placeholder="e.g. Grade 11, Grade 12"
              value={rClasses}
              onChange={(e) => setRClasses(e.target.value)}
            />
          </div>
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="r-fac">
              M23 Facilities Location UUID (optional)
            </label>
            <input
              id="r-fac"
              className="hst-input hst-mono"
              placeholder="Optional M23 location ID"
              value={rFacLoc}
              onChange={(e) => setRFacLoc(e.target.value)}
            />
          </div>
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setRoomModalOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              Save Room
            </button>
          </div>
        </form>
      </Modal>

      {/* Staff Modal */}
      <Modal
        open={staffModalOpen}
        title="Assign Hostel Staff Duty"
        onClose={() => setStaffModalOpen(false)}
      >
        <form onSubmit={(e) => void handleAssignStaff(e)} className="hst-form-grid">
          <div className="hst-field hst-form-full">
            <label className="hst-label" htmlFor="st-user">
              Staff User UUID *
            </label>
            <input
              id="st-user"
              className="hst-input hst-mono"
              required
              placeholder="Active school staff member UUID"
              value={sUserId}
              onChange={(e) => setSUserId(e.target.value)}
            />
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="st-role">
              Hostel Role *
            </label>
            <select
              id="st-role"
              className="hst-select"
              value={sRole}
              onChange={(e) => setSRole(e.target.value as StaffRole)}
            >
              <option value="warden">Warden (decide + operate + incident)</option>
              <option value="assistant_warden">Assistant Warden (optional decide)</option>
              <option value="matron">Matron (operate + incident)</option>
              <option value="security">Security (operate only; no incidents)</option>
              <option value="mess_incharge">Mess In-Charge (view + mess roster)</option>
            </select>
          </div>
          <div className="hst-field">
            <label className="hst-label" htmlFor="st-valid">
              Valid Until (optional)
            </label>
            <input
              id="st-valid"
              type="date"
              className="hst-input"
              value={sValidTo}
              onChange={(e) => setSValidTo(e.target.value)}
            />
          </div>
          {sRole === "assistant_warden" ? (
            <div className="hst-field hst-form-full">
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={sCanDecide}
                  onChange={(e) => setSCanDecide(e.target.checked)}
                />
                Delegate decision authority (can approve applications, offers, leaves, transfers, visitors)
              </label>
            </div>
          ) : null}
          <div className="hst-form-full" style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              className="hst-btn hst-btn-ghost"
              onClick={() => setStaffModalOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="hst-btn hst-btn-primary" disabled={busy}>
              Assign Staff
            </button>
          </div>
        </form>
      </Modal>
    </main>
  );
}
