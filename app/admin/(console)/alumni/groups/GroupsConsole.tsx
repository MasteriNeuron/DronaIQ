"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  alumniApi,
  extractList,
  mapAlumniApiError,
  type AlumniGroup,
  type GroupMember,
} from "../_lib/api";
import {
  BoundaryDisclosure,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  SuccessBanner,
} from "../_components/AlumniUI";

export default function GroupsConsole() {
  const [categoryFilter, setCategoryFilter] = useState("");
  const [groups, setGroups] = useState<AlumniGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Create group form
  const [name, setName] = useState("");
  const [category, setCategory] = useState<"batch" | "campus" | "programme" | "region" | "interest">("batch");
  const [description, setDescription] = useState("");
  const [joinPolicy, setJoinPolicy] = useState<"open" | "approval">("approval");

  // Members modal
  const [selectedGroup, setSelectedGroup] = useState<AlumniGroup | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);

  const loadGroups = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await alumniApi.listGroups({ category: categoryFilter || undefined });
      setGroups(extractList<AlumniGroup>(res, ["groups", "items", "rows"]));
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setLoading(false);
    }
  }, [categoryFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadGroups();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadGroups]);

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.createGroup({
        name: name.trim(),
        category,
        description: description.trim() || undefined,
        join_policy: joinPolicy,
      });
      setSuccess("Alumni group created.");
      setName("");
      setDescription("");
      await loadGroups();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function openMembers(group: AlumniGroup) {
    setSelectedGroup(group);
    setMembersLoading(true);
    setError(null);
    try {
      const res = await alumniApi.listGroupMembers(group.id);
      setMembers(extractList<GroupMember>(res, ["members", "items", "rows"]));
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setMembersLoading(false);
    }
  }

  async function handleJoin(groupId: string) {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.joinGroup(groupId);
      setSuccess("Join request submitted or membership activated.");
      await loadGroups();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleLeave(groupId: string) {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.leaveGroup(groupId);
      setSuccess("You have left the group.");
      await loadGroups();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleMemberDecision(memberId: string, decision: "approve" | "reject") {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.decideGroupMember(memberId, { decision });
      setSuccess(`Join request ${decision === "approve" ? "approved" : "rejected"}.`);
      if (selectedGroup) await openMembers(selectedGroup);
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleRoleChange(profileId: string, role: string) {
    if (!selectedGroup) return;
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.updateGroupMemberRole(selectedGroup.id, { profile_id: profileId, role });
      setSuccess(`Member role updated to ${role}.`);
      await openMembers(selectedGroup);
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Module 33 · Chapters & Communities"
        title="Groups & Communities"
        subtitle="Organize alumni by batch, campus, programme, region, or interest with moderated join approvals and role governance."
      />

      <BoundaryDisclosure
        title="Moderation Separation of Duties"
        text="A user cannot approve or reject their own group join request (self_decision 403). Group moderators and alumni staff review pending membership requests."
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Panel title="Create Community Group" subtitle="Batch, campus, programme, regional chapter, or interest group.">
          <form className="space-y-3" onSubmit={(e) => void handleCreateGroup(e)}>
            <div>
              <label className="alu-label" htmlFor="grp-name">Group Name *</label>
              <input id="grp-name" className="alu-input" required value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label className="alu-label" htmlFor="grp-cat">Category</label>
              <select id="grp-cat" className="alu-select" value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
                <option value="batch">Batch / Class</option>
                <option value="campus">Campus</option>
                <option value="programme">Programme</option>
                <option value="region">Region / City Chapter</option>
                <option value="interest">Interest / Industry</option>
              </select>
            </div>
            <div>
              <label className="alu-label" htmlFor="grp-pol">Join Policy</label>
              <select id="grp-pol" className="alu-select" value={joinPolicy} onChange={(e) => setJoinPolicy(e.target.value as typeof joinPolicy)}>
                <option value="approval">Approval required</option>
                <option value="open">Open to Verified Alumni</option>
              </select>
            </div>
            <div>
              <label className="alu-label" htmlFor="grp-desc">Description</label>
              <textarea id="grp-desc" className="alu-textarea" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <button type="submit" className="alu-btn alu-btn-primary w-full">
              Create Group
            </button>
          </form>
        </Panel>

        <Panel
          title="Alumni Groups"
          subtitle="Join, leave, or inspect members and pending join requests."
          className="lg:col-span-2"
          actions={
            <select
              aria-label="Filter by category"
              className="alu-select w-40"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="">All Categories</option>
              <option value="batch">Batch</option>
              <option value="campus">Campus</option>
              <option value="programme">Programme</option>
              <option value="region">Region</option>
              <option value="interest">Interest</option>
            </select>
          }
        >
          {loading ? (
            <LoadingBlock label="Loading groups..." />
          ) : groups.length === 0 ? (
            <EmptyState title="No alumni groups yet" description="Create a batch, campus, or regional chapter to start building communities." />
          ) : (
            <div className="alu-table-wrap">
              <table className="alu-table">
                <thead>
                  <tr>
                    <th>Group</th>
                    <th>Category</th>
                    <th>Policy</th>
                    <th>Members</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <tr key={g.id}>
                      <td>
                        <div className="font-semibold text-[#10243D]">{g.name}</div>
                        {g.description ? <div className="text-xs text-[#52647C]">{g.description}</div> : null}
                      </td>
                      <td>
                        <StatusBadge status={g.category ?? "batch"} />
                      </td>
                      <td className="text-xs text-[#52647C]">{(g.join_policy === "open" ? "open" : "approval required")}</td>
                      <td className="alu-num">{g.member_count ?? 0}</td>
                      <td>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            className="alu-btn alu-btn-sm alu-btn-secondary"
                            onClick={() => void openMembers(g)}
                          >
                            Members
                          </button>
                          {g.is_member ? (
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-danger"
                              onClick={() => void handleLeave(g.id)}
                            >
                              Leave
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-primary"
                              onClick={() => void handleJoin(g.id)}
                            >
                              Join
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <ModalShell
        open={Boolean(selectedGroup)}
        title={selectedGroup ? `Members · ${selectedGroup.name}` : "Group Members"}
        onClose={() => setSelectedGroup(null)}
      >
        {membersLoading ? (
          <LoadingBlock label="Loading group members..." />
        ) : members.length === 0 ? (
          <EmptyState title="No members or pending requests" description="Alumni who join this group will appear here." />
        ) : (
          <div className="alu-table-wrap">
            <table className="alu-table">
              <thead>
                <tr>
                  <th>Alumnus</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.id}>
                    <td className="font-semibold text-[#10243D]">{m.full_name ?? m.profile_id ?? m.id}</td>
                    <td>
                      <select
                        aria-label={`Role for ${m.full_name ?? m.id}`}
                        className="alu-select w-36"
                        value={m.role}
                        onChange={(e) => void handleRoleChange(m.profile_id ?? m.id, e.target.value)}
                      >
                        <option value="member">member</option>
                        <option value="coordinator">coordinator</option>
                        <option value="moderator">moderator</option>
                      </select>
                    </td>
                    <td>
                      <StatusBadge status={m.status} />
                    </td>
                    <td>
                      {m.status === "pending" ? (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            className="alu-btn alu-btn-sm alu-btn-primary"
                            onClick={() => void handleMemberDecision(m.id, "approve")}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="alu-btn alu-btn-sm alu-btn-danger"
                            onClick={() => void handleMemberDecision(m.id, "reject")}
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-[#52647C]">Active</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ModalShell>
    </div>
  );
}
