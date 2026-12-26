import mongoose from "mongoose";

const schema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", unique: true },
    // Each turn is { messages: [...] } in the OpenAI chat format (user, assistant, tool).
    turns: { type: [mongoose.Schema.Types.Mixed], default: [] },
    // Gate state: the preview waiting for a yes, an amount waiting for agreement, the spending limit.
    state: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    turnCount: { type: Number, default: 0 },
}, { timestamps: true });

export default mongoose.model("Conversation", schema);