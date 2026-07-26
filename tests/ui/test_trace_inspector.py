import re

from playwright.sync_api import expect, sync_playwright

import trackio
from trackio import Run, Trace


def test_trace_inspector_annotations_persist(temp_dir):
    project = "test_trace_inspector"
    run = Run(url=None, project=project, client=None, name="agent-run", space_id=None)
    run.log(
        {
            "conversation": Trace(
                messages=[
                    {"role": "user", "content": "Please inspect this sentence."},
                    {
                        "role": "assistant",
                        "content": "",
                        "tool_calls": [
                            {
                                "id": "call-1",
                                "type": "function",
                                "function": {
                                    "name": "read",
                                    "arguments": {"path": "/tmp/example.ts"},
                                },
                            }
                        ],
                    },
                    {
                        "role": "tool",
                        "tool_call_id": "call-1",
                        "name": "read",
                        "content": "export const answer: number = 42;",
                    },
                    {
                        "role": "assistant",
                        "content": (
                            "## Result\n\nInspection **complete**.\n\n"
                            "```typescript\nconst status: string = 'done';\n```"
                        ),
                    },
                ],
                metadata={"model": "test-model", "status": "settled"},
            )
        }
    )
    run.finish()

    app, _, _, full_url = trackio.show(
        project=project, block_thread=False, open_browser=False
    )

    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            page = browser.new_page(viewport={"width": 1600, "height": 900})
            page.set_default_timeout(5000)
            page.goto(full_url)
            page.get_by_role("button", name="Traces", exact=True).click()

            expect(page.locator(".trace-list-item")).to_have_count(1)
            expect(page).to_have_url(re.compile(r".*[?&]trace=.*"))
            expect(page.locator(".message-card.role-user")).to_contain_text(
                "Please inspect this sentence."
            )
            expect(page.locator(".tool-card")).to_have_count(1)
            page.locator(".tool-card summary").click()
            expect(page.locator(".tool-body section").nth(0)).to_contain_text(
                "/tmp/example.ts"
            )
            expect(page.locator(".tool-body section").nth(1)).to_contain_text(
                "export const answer: number = 42;"
            )
            expect(page.locator(".tool-body section").nth(1)).to_contain_text(
                "TypeScript"
            )
            expect(
                page.locator(
                    ".message-card.role-assistant .markdown-heading-2",
                    has_text="Result",
                )
            ).to_be_visible()
            assistant = page.locator(".message-card.role-assistant").last
            expect(assistant.locator(".hljs-keyword")).to_have_text("const")
            assistant.get_by_role("button", name="Show Markdown source").click()
            expect(assistant.locator(".message-source")).to_contain_text("## Result")
            assistant.get_by_role("button", name="Show rendered Markdown").click()
            expect(assistant.locator(".markdown-heading-2")).to_have_text("Result")

            annotatable = page.locator(".message-card.role-user .annotatable-text")
            annotatable.evaluate(
                """element => {
                    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
                    let text = walker.nextNode();
                    while (text && !text.data.includes('inspect')) text = walker.nextNode();
                    const start = text.data.indexOf('inspect');
                    const range = document.createRange();
                    range.setStart(text, start);
                    range.setEnd(text, start + 'inspect'.length);
                    const selection = window.getSelection();
                    selection.removeAllRanges();
                    selection.addRange(range);
                    element.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
                }"""
            )

            dialog = page.get_by_role("dialog", name="Add annotation")
            expect(dialog).to_be_visible()
            dialog.get_by_role("textbox", name="Note").fill("Review this phrase")
            dialog.get_by_role("combobox", name="Tags").fill("review, wording")
            save_button = dialog.get_by_role("button", name="Save")
            expect(save_button).to_have_css("background-color", "rgb(194, 65, 12)")
            save_button.hover()
            expect(save_button).to_have_css("background-color", "rgb(154, 52, 18)")
            expect(save_button).to_have_css("color", "rgb(255, 255, 255)")
            save_button.click()

            expect(
                page.locator(".message-card.role-user .annotation-highlight")
            ).to_have_text("inspect")
            expect(page.locator(".annotation-card")).to_contain_text(
                "Review this phrase"
            )

            code = (
                page.locator(".tool-body section").nth(1).locator(".annotatable-text")
            )
            code.evaluate(
                """element => {
                    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
                    let text = walker.nextNode();
                    while (text && !text.data.includes('answer')) text = walker.nextNode();
                    const start = text.data.indexOf('answer');
                    const range = document.createRange();
                    range.setStart(text, start);
                    range.setEnd(text, start + 'answer'.length);
                    const selection = window.getSelection();
                    selection.removeAllRanges();
                    selection.addRange(range);
                    element.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
                }"""
            )
            dialog = page.get_by_role("dialog", name="Add annotation")
            dialog.get_by_role("textbox", name="Note").fill("Check this code")
            dialog.get_by_role("combobox", name="Tags").fill("code")
            dialog.get_by_role("button", name="Save").click()
            expect(page.locator(".annotation-highlight")).to_have_count(2)
            expect(
                page.locator(".tool-body section")
                .nth(1)
                .locator(".annotation-highlight")
            ).to_have_text("answer")

            page.reload()
            expect(page.locator(".annotation-highlight")).to_have_count(2)
            page.locator(".message-card.role-user .annotation-highlight").click()
            expect(page.get_by_role("dialog", name="Edit annotation")).to_be_visible()

            browser.close()
    finally:
        trackio.delete_project(project, force=True)
        app.close()
